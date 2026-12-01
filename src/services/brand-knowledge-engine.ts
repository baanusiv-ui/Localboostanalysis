/**
 * Paanagam Intelligence — Centralized Brand Knowledge Engine
 *
 * Pre-seeds verified Paanagam Café Valayapatty identity and dynamically merges
 * authoritative live Firebase POS catalog, inventory/availability, approved offers,
 * loyalty stats, and recent campaign history per outletId.
 *
 * Authoritative boundary:
 *   - Live POS catalog (`pbosMenuCatalog`), verified outlet settings (`pbosOutlets`),
 *     and offers (`pbosOffers`) ALWAYS win over seeded defaults.
 *   - Never exposes secrets, API keys, BOM costs, or internal bank/cash balances.
 */

import crypto from 'node:crypto';
import { DEFAULT_PBOS_OUTLET_ID } from '../lib/pbos-rbac.ts';
import {
  PBOS_FIRESTORE_COLLECTIONS as C,
  resolvePbosPersistenceAdapter,
  type PbosPersistenceAdapter,
} from './pbos-firestore-store.ts';
import {
  OFFICIAL_VALAYAPATTY_IDENTITY,
  VALAYAPATTY_CANONICAL_URL,
  VERIFIED_CANONICAL_PUBLIC_MENU,
} from './public-landing-service.ts';

export interface BrandKnowledgeProfile {
  id: string;
  outletId: string;
  brandNameEn: string;
  brandNameTa: string;
  tagline: string;
  taglineEn: string;
  address: string;
  tamilAddress: string;
  openingDateIso: string;
  openingHoursDisplay: string;
  phone: string;
  websiteUrl: string;
  primaryLanguage: 'ta' | 'en';
  secondaryLanguage: 'en' | 'ta';
  supportedLanguages: Array<'ta' | 'en' | 'tanglish' | 'bilingual'>;
  visualPalette: {
    warmIvory: string;
    mustardYellow: string;
    darkWalnut: string;
    accentGold: string;
  };
  aestheticMotif: string;
  toneOfVoice: string;
  audiencePersonas: string[];
  bannedClaims: string[];
  faqs: Array<{ id: string; questionEn: string; questionTa: string; answerEn: string; answerTa: string }>;
  festivalCalendar: Array<{ id: string; nameEn: string; nameTa: string; monthDay: string; theme: string }>;
  updatedByUid: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LiveMenuKnowledgeItem {
  sku: string;
  name: string;
  tamilName: string;
  category: string;
  priceInr: number;
  available: boolean;
  availableOnWebsite: boolean;
  availabilityStatus: string;
  isSignature: boolean;
  source: 'firebase_pos_catalog' | 'verified_canonical_baseline';
}

export interface LiveOfferKnowledgeItem {
  id: string;
  title: string;
  code: string | null;
  discountText: string;
  active: boolean;
  expiresAt: string | null;
}

export interface BrandContextSnapshot {
  outletId: string;
  profile: BrandKnowledgeProfile;
  preLaunchMode: boolean;
  daysUntilOpening: number;
  menuItems: LiveMenuKnowledgeItem[];
  availableMenuItems: LiveMenuKnowledgeItem[];
  unavailableMenuItems: LiveMenuKnowledgeItem[];
  activeOffers: LiveOfferKnowledgeItem[];
  expiredOffers: LiveOfferKnowledgeItem[];
  loyaltySummary: {
    totalMembers: number;
    vipMembers: number;
    inactiveCandidates: number;
    consentedWhatsappCount: number;
  };
  recentCampaignTopics: string[];
  dataFreshness: {
    menuSource: 'firebase_pos_catalog' | 'verified_canonical_baseline';
    outletRecordPresent: boolean;
    offersCount: number;
    fetchedAt: string;
  };
}

export function normalizeMarketingOutletId(outletId?: string | null): string {
  const clean = String(outletId || DEFAULT_PBOS_OUTLET_ID)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-');
  return clean || DEFAULT_PBOS_OUTLET_ID;
}

export function createSeededBrandProfile(outletId: string, nowIso = new Date().toISOString()): BrandKnowledgeProfile {
  const normOutlet = normalizeMarketingOutletId(outletId);
  return {
    id: normOutlet,
    outletId: normOutlet,
    brandNameEn: OFFICIAL_VALAYAPATTY_IDENTITY.businessName,
    brandNameTa: 'பானகம் கஃபே',
    tagline: 'காபியும் கதையும்',
    taglineEn: 'Coffee & Conversations — Heritage Filter Coffee & Evening Snacks',
    address: OFFICIAL_VALAYAPATTY_IDENTITY.fullAddress,
    tamilAddress: OFFICIAL_VALAYAPATTY_IDENTITY.tamilAddress,
    openingDateIso: '2026-12-27',
    openingHoursDisplay: '05:00–20:00 (5:00 AM – 8:00 PM IST)',
    phone: '+91 7871797171',
    websiteUrl: VALAYAPATTY_CANONICAL_URL,
    primaryLanguage: 'ta',
    secondaryLanguage: 'en',
    supportedLanguages: ['ta', 'en', 'tanglish', 'bilingual'],
    visualPalette: {
      warmIvory: '#FFF8E7',
      mustardYellow: '#D97706',
      darkWalnut: '#3E2723',
      accentGold: '#D6A437',
    },
    aestheticMotif:
      'Authentic Tamil highway hospitality, brass davara-tumbler filter coffee, Warm Ivory & Mustard Yellow with Dark Walnut ink and ornamental kolam geometry',
    toneOfVoice:
      'Warm, respectful Tamil hospitality; concise, honest pricing; locally rooted in Valayapatty & Namakkal without hype or unverified superlatives.',
    audiencePersonas: [
      'Valayapatty & Namakkal morning filter coffee regulars (5:00 AM–9:00 AM)',
      'Trichy–Salem highway travelers seeking clean refreshments',
      'Local families visiting for evening traditional snacks & beverages (4:00 PM–8:00 PM)',
    ],
    bannedClaims: [
      '#1 café in Tamil Nadu / India (unless independently verified)',
      'Unverified medical or weight-loss claims',
      'Discounts or menu prices not present in live PBOS catalog/offers',
      'AI-generated food photos presented as authentic real-dish photographs',
    ],
    faqs: [
      {
        id: 'faq-opening',
        questionEn: 'When does Paanagam Café Valayapatty open?',
        questionTa: 'பானகம் கஃபே வளையப்பட்டி எப்போது திறக்கப்படுகிறது?',
        answerEn: 'Grand Opening is scheduled for 27 December 2026, open daily from 5:00 AM to 8:00 PM IST.',
        answerTa: 'டிசம்பர் 27, 2026 அன்று திறப்பு விழா நடைபெறுகிறது; தினமும் காலை 5:00 மணி முதல் இரவு 8:00 மணி வரை திறந்திருக்கும்.',
      },
      {
        id: 'faq-location',
        questionEn: 'Where is Paanagam Café located?',
        questionTa: 'பானகம் கஃபே எங்கே அமைந்துள்ளது?',
        answerEn: '3/15 Trichy Road, Valayapatty, Namakkal, Tamil Nadu 637020 (Salem–Trichy Highway). Call or WhatsApp +91 7871797171.',
        answerTa: '3/15 திருச்சி சாலை, வளையப்பட்டி, நாமக்கல், தமிழ்நாடு 637020. தொடர்புக்கு: +91 7871797171.',
      },
    ],
    festivalCalendar: [
      { id: 'fest-opening', nameEn: 'Grand Opening Day', nameTa: 'திறப்பு விழா', monthDay: '2026-12-27', theme: 'Inaugural filter coffee welcome' },
      { id: 'fest-pongal', nameEn: 'Thai Pongal', nameTa: 'தைப் பொங்கல்', monthDay: '01-14', theme: 'Harvest gratitude & traditional panagam' },
      { id: 'fest-puthandu', nameEn: 'Tamil Puthandu', nameTa: 'தமிழ் புத்தாண்டு', monthDay: '04-14', theme: 'New year festive beverages & family gatherings' },
      { id: 'fest-aadi', nameEn: 'Aadi Perukku', nameTa: 'ஆடிப் பெருக்கு', monthDay: '08-03', theme: 'Traditional evening snacks & cooling heritage drinks' },
      { id: 'fest-deepavali', nameEn: 'Deepavali', nameTa: 'தீபாவளி', monthDay: '11-01', theme: 'Festive sweets, evening snacks & family coffee' },
    ],
    updatedByUid: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function getOrCreateBrandProfile(params: {
  outletId?: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<BrandKnowledgeProfile> {
  const outletId = normalizeMarketingOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const existing = await adapter.getDoc<BrandKnowledgeProfile>(C.brandKnowledge, outletId).catch(() => null);
  if (existing && existing.outletId === outletId) {
    return existing;
  }
  const seeded = createSeededBrandProfile(outletId);
  await adapter.setDoc(C.brandKnowledge, outletId, seeded);
  return seeded;
}

export async function updateBrandKnowledgeProfile(params: {
  outletId?: string;
  actorUid: string;
  patch: Partial<Omit<BrandKnowledgeProfile, 'id' | 'outletId' | 'createdAt'>>;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<BrandKnowledgeProfile> {
  const outletId = normalizeMarketingOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const current = await getOrCreateBrandProfile({ outletId, adapter, idToken: params.idToken });
  const nowIso = new Date().toISOString();

  const updated: BrandKnowledgeProfile = {
    ...current,
    brandNameEn: typeof params.patch.brandNameEn === 'string' && params.patch.brandNameEn.trim() ? params.patch.brandNameEn.trim().slice(0, 120) : current.brandNameEn,
    brandNameTa: typeof params.patch.brandNameTa === 'string' && params.patch.brandNameTa.trim() ? params.patch.brandNameTa.trim().slice(0, 120) : current.brandNameTa,
    tagline: typeof params.patch.tagline === 'string' && params.patch.tagline.trim() ? params.patch.tagline.trim().slice(0, 160) : current.tagline,
    taglineEn: typeof params.patch.taglineEn === 'string' && params.patch.taglineEn.trim() ? params.patch.taglineEn.trim().slice(0, 200) : current.taglineEn,
    address: typeof params.patch.address === 'string' && params.patch.address.trim() ? params.patch.address.trim().slice(0, 300) : current.address,
    tamilAddress: typeof params.patch.tamilAddress === 'string' && params.patch.tamilAddress.trim() ? params.patch.tamilAddress.trim().slice(0, 300) : current.tamilAddress,
    openingDateIso: typeof params.patch.openingDateIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.patch.openingDateIso.trim())
      ? params.patch.openingDateIso.trim()
      : current.openingDateIso,
    openingHoursDisplay: typeof params.patch.openingHoursDisplay === 'string' && params.patch.openingHoursDisplay.trim()
      ? params.patch.openingHoursDisplay.trim().slice(0, 120)
      : current.openingHoursDisplay,
    phone: typeof params.patch.phone === 'string' && params.patch.phone.trim() ? params.patch.phone.trim().slice(0, 40) : current.phone,
    websiteUrl: typeof params.patch.websiteUrl === 'string' && params.patch.websiteUrl.trim() ? params.patch.websiteUrl.trim().slice(0, 240) : current.websiteUrl,
    aestheticMotif: typeof params.patch.aestheticMotif === 'string' && params.patch.aestheticMotif.trim() ? params.patch.aestheticMotif.trim().slice(0, 500) : current.aestheticMotif,
    toneOfVoice: typeof params.patch.toneOfVoice === 'string' && params.patch.toneOfVoice.trim() ? params.patch.toneOfVoice.trim().slice(0, 500) : current.toneOfVoice,
    audiencePersonas: Array.isArray(params.patch.audiencePersonas)
      ? params.patch.audiencePersonas.map((x) => String(x).trim()).filter(Boolean).slice(0, 12)
      : current.audiencePersonas,
    bannedClaims: Array.isArray(params.patch.bannedClaims)
      ? params.patch.bannedClaims.map((x) => String(x).trim()).filter(Boolean).slice(0, 16)
      : current.bannedClaims,
    faqs: Array.isArray(params.patch.faqs) ? params.patch.faqs.slice(0, 20) : current.faqs,
    festivalCalendar: Array.isArray(params.patch.festivalCalendar) ? params.patch.festivalCalendar.slice(0, 20) : current.festivalCalendar,
    updatedByUid: params.actorUid,
    updatedAt: nowIso,
  };

  await adapter.setDoc(C.brandKnowledge, outletId, updated);
  await adapter.setDoc(C.marketingAuditLogs, `brand_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`, {
    id: `brand_${Date.now()}`,
    outletId,
    eventType: 'brand_knowledge_updated',
    actorUid: params.actorUid,
    createdAt: nowIso,
  });
  return updated;
}

export function getIstDateIso(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export async function getBrandContextSnapshot(params: {
  outletId?: string;
  now?: Date;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<BrandContextSnapshot> {
  const outletId = normalizeMarketingOutletId(params.outletId);
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const now = params.now || new Date();

  const [profile, outletDoc, menuDocs, offerDocs, loyaltyDocs, campaignDocs] = await Promise.all([
    getOrCreateBrandProfile({ outletId, adapter, idToken: params.idToken }),
    adapter.getDoc<Record<string, any>>(C.outlets, outletId).catch(() => null),
    adapter.queryDocs<Record<string, any>>(C.menuCatalog, { field: 'outletId', value: outletId }).catch(() => []),
    adapter.queryDocs<Record<string, any>>(C.offers, { field: 'outletId', value: outletId }).catch(() => []),
    adapter.queryDocs<Record<string, any>>(C.loyaltyCustomers, { field: 'outletId', value: outletId }).catch(() => []),
    adapter.queryDocs<Record<string, any>>(C.marketingCampaigns, { field: 'outletId', value: outletId }).catch(() => []),
  ]);

  // Live outlet doc wins over defaults if present
  const mergedProfile: BrandKnowledgeProfile = outletDoc
    ? {
        ...profile,
        brandNameEn: String(outletDoc.name || outletDoc.businessName || profile.brandNameEn),
        phone: String(outletDoc.phone || profile.phone),
        address: String(outletDoc.address || profile.address),
      }
    : profile;

  const liveMenuRaw = menuDocs.map((d) => d.data);
  const menuSource: 'firebase_pos_catalog' | 'verified_canonical_baseline' =
    liveMenuRaw.length > 0 ? 'firebase_pos_catalog' : 'verified_canonical_baseline';

  const menuItems: LiveMenuKnowledgeItem[] =
    liveMenuRaw.length > 0
      ? liveMenuRaw.map((m) => {
          const availabilityStatus = String(m.availability || (m.available === false ? 'sold_out' : 'available'));
          const available = m.available !== false && availabilityStatus !== 'sold_out' && availabilityStatus !== 'inactive';
          return {
            sku: String(m.sku || m.id),
            name: String(m.name || ''),
            tamilName: String(m.tamilName || m.name || ''),
            category: String(m.category || 'menu'),
            priceInr: Number(m.priceInr || 0),
            available,
            availableOnWebsite: m.availableOnWebsite !== false && available,
            availabilityStatus,
            isSignature: Boolean(m.isSignature),
            source: 'firebase_pos_catalog',
          };
        })
      : VERIFIED_CANONICAL_PUBLIC_MENU.map((m) => ({
          sku: m.id,
          name: m.name,
          tamilName: m.tamilName,
          category: m.sectionTitleEn,
          priceInr: m.priceInr,
          available: m.available,
          availableOnWebsite: m.available,
          availabilityStatus: m.available ? 'available' : 'sold_out',
          isSignature: m.isSignature,
          source: 'verified_canonical_baseline',
        }));

  const availableMenuItems = menuItems.filter((m) => m.available);
  const unavailableMenuItems = menuItems.filter((m) => !m.available);

  const nowMs = now.getTime();
  const parsedOffers: LiveOfferKnowledgeItem[] = offerDocs.map((d) => {
    const o = d.data;
    const expiresAt = o.expiresAt ? String(o.expiresAt) : null;
    const notExpired = !expiresAt || Date.parse(expiresAt) >= nowMs;
    const isActive = o.active !== false && o.status !== 'inactive' && o.status !== 'expired' && notExpired;
    return {
      id: String(o.id || d.id),
      title: String(o.title || o.name || 'Offer'),
      code: o.code ? String(o.code) : null,
      discountText: String(o.discountText || o.description || ''),
      active: isActive,
      expiresAt,
    };
  });

  const activeOffers = parsedOffers.filter((o) => o.active);
  const expiredOffers = parsedOffers.filter((o) => !o.active);

  const loyaltyRaw = loyaltyDocs.map((d) => d.data);
  const vipMembers = loyaltyRaw.filter((c) => Number(c.visitsCount || 0) >= 5 || Number(c.pointsBalance || 0) >= 200).length;
  const inactiveCandidates = loyaltyRaw.filter((c) => {
    const last = c.lastVisitAt ? Date.parse(String(c.lastVisitAt)) : 0;
    return last > 0 && nowMs - last > 21 * 86_400_000;
  }).length;
  const consentedWhatsappCount = loyaltyRaw.filter((c) => c.whatsappOptIn === true && c.doNotContact !== true).length;

  const todayIst = getIstDateIso(now);
  const openingMs = Date.parse(`${mergedProfile.openingDateIso}T00:00:00+05:30`);
  const todayIstMs = Date.parse(`${todayIst}T00:00:00+05:30`);
  const daysUntilOpening = Math.max(0, Math.ceil((openingMs - todayIstMs) / 86_400_000));
  const preLaunchMode = todayIst < mergedProfile.openingDateIso;

  const recentCampaignTopics = campaignDocs
    .map((d) => String(d.data.title || d.data.theme || ''))
    .filter(Boolean)
    .slice(0, 10);

  return {
    outletId,
    profile: mergedProfile,
    preLaunchMode,
    daysUntilOpening,
    menuItems,
    availableMenuItems,
    unavailableMenuItems,
    activeOffers,
    expiredOffers,
    loyaltySummary: {
      totalMembers: loyaltyRaw.length,
      vipMembers,
      inactiveCandidates,
      consentedWhatsappCount,
    },
    recentCampaignTopics,
    dataFreshness: {
      menuSource,
      outletRecordPresent: Boolean(outletDoc),
      offersCount: parsedOffers.length,
      fetchedAt: now.toISOString(),
    },
  };
}

export function buildCompactPromptContext(snapshot: BrandContextSnapshot): string {
  const { profile } = snapshot;
  const availableMenuSummary = snapshot.availableMenuItems
    .slice(0, 12)
    .map((m) => `${m.name} (${m.tamilName}) - INR ${m.priceInr}`)
    .join('; ');
  const unavailableSummary =
    snapshot.unavailableMenuItems.length > 0
      ? snapshot.unavailableMenuItems.map((m) => `${m.name} [UNAVAILABLE/SOLD OUT]`).join(', ')
      : 'None';
  const activeOffersSummary =
    snapshot.activeOffers.length > 0
      ? snapshot.activeOffers.map((o) => `${o.title}${o.code ? ` (${o.code})` : ''}: ${o.discountText}`).join('; ')
      : 'No active promotional discounts';

  return [
    `BRAND_IDENTITY: ${profile.brandNameEn} / ${profile.brandNameTa} | Tagline: ${profile.tagline}`,
    `ADDRESS: ${profile.address} | PHONE: ${profile.phone} | HOURS: ${profile.openingHoursDisplay}`,
    `LAUNCH_MODE: ${snapshot.preLaunchMode ? `Pre-Launch Countdown (${snapshot.daysUntilOpening} days until ${profile.openingDateIso})` : 'Post-Opening Live Café'}`,
    `LANGUAGES: Primary=${profile.primaryLanguage}, Secondary=${profile.secondaryLanguage}`,
    `PALETTE: Warm Ivory ${profile.visualPalette.warmIvory}, Mustard Yellow ${profile.visualPalette.mustardYellow}, Dark Walnut ${profile.visualPalette.darkWalnut}`,
    `AVAILABLE_POS_MENU (${snapshot.dataFreshness.menuSource}): ${availableMenuSummary}`,
    `SOLD_OUT_ITEMS_DO_NOT_PROMOTE: ${unavailableSummary}`,
    `ACTIVE_OFFERS: ${activeOffersSummary}`,
    `BANNED_CLAIMS: ${profile.bannedClaims.join(' | ')}`,
  ].join('\n');
}
