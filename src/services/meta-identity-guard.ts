import {
  NAMAKKAL_MARKET_META_CONFIG,
  PAANAGAM_WHATSAPP_CONFIG,
  isObsoleteWhatsappAssetId,
} from '../config/metaWhatsappConfig.ts';

/**
 * Meta Identity Guard — Dual-App Isolation & Verification
 *
 * Strictly separates and validates all Meta ecosystem identifiers so:
 * - Namakkal Market Meta App ID (29188659877407279) can NEVER be reused as a Facebook Page ID, Instagram Business ID, or WhatsApp App ID.
 * - Paanagam Messaging WhatsApp App ID (2778182889262054) remains strictly isolated from Namakkal Market FB/IG assets.
 * - Obsolete/unapproved asset IDs (1141437475556104, 1712639070205380, 102421852745880, 2120765425218505, 659350459843324, 779454168588200, 1353107624562971) are stripped.
 */

export const KNOWN_PAANAGAM_META_APP_ID = (
  process.env.META_APP_ID ||
  process.env.FACEBOOK_APP_ID ||
  NAMAKKAL_MARKET_META_CONFIG.appId
).trim();

export const KNOWN_PAANAGAM_WHATSAPP_APP_ID = (
  process.env.WHATSAPP_META_APP_ID ||
  PAANAGAM_WHATSAPP_CONFIG.metaAppId
).trim();

export interface MetaIdentityInput {
  metaAppId?: string | null;
  whatsappMetaAppId?: string | null;
  facebookPageId?: string | null;
  facebookPageName?: string | null;
  instagramBusinessId?: string | null;
  instagramUsername?: string | null;
  metaBusinessPortfolioId?: string | null;
  wabaId?: string | null;
  whatsappPhoneNumberId?: string | null;
}

export interface SanitizedMetaIdentity {
  metaAppId: string;
  whatsappMetaAppId: string;
  facebookPageId: string | null;
  facebookPageName: string | null;
  instagramBusinessId: string | null;
  instagramUsername: string | null;
  metaBusinessPortfolioId: string | null;
  wabaId: string | null;
  whatsappPhoneNumberId: string | null;
}

export interface MetaIdentityValidationResult {
  valid: boolean;
  fbIdValid: boolean;
  igIdValid: boolean;
  whatsappIdsValid: boolean;
  issues: string[];
  sanitized: SanitizedMetaIdentity;
}

function cleanId(val: unknown): string | null {
  const s = String(val ?? '').trim();
  return s.length > 0 ? s : null;
}

function isValidGraphIdFormat(id: string | null): boolean {
  if (!id) return false;
  if (/[@/\s]|https?:/i.test(id)) return false;
  return /^[A-Za-z0-9_-]{4,64}$/.test(id);
}

/**
 * Validates that Facebook Page ID, Instagram Business Account ID, Meta App ID,
 * WhatsApp Meta App ID, Business Portfolio ID, WABA ID, and WhatsApp Phone Number ID
 * are strictly distinct and free of obsolete IDs.
 */
export function validateDistinctMetaIdentities(input: MetaIdentityInput): MetaIdentityValidationResult {
  const metaAppId = cleanId(input.metaAppId) || KNOWN_PAANAGAM_META_APP_ID;
  const whatsappMetaAppId = cleanId(input.whatsappMetaAppId) || KNOWN_PAANAGAM_WHATSAPP_APP_ID;
  const rawFbPageId = cleanId(input.facebookPageId);
  const rawIgId = cleanId(input.instagramBusinessId);
  const rawPortfolioId = cleanId(input.metaBusinessPortfolioId);
  const rawWabaId = cleanId(input.wabaId);
  const rawPhoneId = cleanId(input.whatsappPhoneNumberId);

  const issues: string[] = [];
  let fbPageId = rawFbPageId;
  let igBusinessId = rawIgId;
  let wabaId = rawWabaId;
  let phoneId = rawPhoneId;

  let fbIdValid = Boolean(fbPageId);
  let igIdValid = Boolean(igBusinessId);
  let whatsappIdsValid = true;

  // 1. Facebook Page ID must NOT equal Meta App ID or WhatsApp App ID
  if (fbPageId) {
    if (fbPageId === metaAppId || fbPageId === KNOWN_PAANAGAM_META_APP_ID || fbPageId === whatsappMetaAppId) {
      issues.push(
        `Facebook Page ID (${fbPageId}) matches a Meta App ID. Use Page ID ${NAMAKKAL_MARKET_META_CONFIG.facebookPageId} or re-authorize via Meta OAuth (/me/accounts).`
      );
      fbPageId = null;
      fbIdValid = false;
    } else if (!isValidGraphIdFormat(fbPageId)) {
      issues.push(`Facebook Page ID "${fbPageId}" is not a valid Meta Graph ID.`);
      fbPageId = null;
      fbIdValid = false;
    }
  }

  // 2. Instagram Business Account ID must NOT equal Meta App ID or WhatsApp App ID
  if (igBusinessId) {
    if (igBusinessId === metaAppId || igBusinessId === KNOWN_PAANAGAM_META_APP_ID || igBusinessId === whatsappMetaAppId) {
      issues.push(
        `Instagram Business Account ID (${igBusinessId}) matches a Meta App ID. Use IG ID ${NAMAKKAL_MARKET_META_CONFIG.instagramBusinessAccountId} or query /{facebookPageId}?fields=instagram_business_account.`
      );
      igBusinessId = null;
      igIdValid = false;
    } else if (!isValidGraphIdFormat(igBusinessId)) {
      issues.push(`Instagram Business Account ID "${igBusinessId}" is not a valid Meta Graph ID.`);
      igBusinessId = null;
      igIdValid = false;
    }
  }

  // 3. Facebook Page ID and Instagram Business Account ID MUST be distinct
  if (fbPageId && igBusinessId && fbPageId === igBusinessId) {
    issues.push(
      `Facebook Page ID and Instagram Business Account ID cannot share the same identifier (${fbPageId}).`
    );
    igBusinessId = null;
    igIdValid = false;
  }

  // 4. WhatsApp WABA ID and Phone Number ID must not be obsolete, match App IDs, or equal each other
  if (wabaId) {
    if (isObsoleteWhatsappAssetId(wabaId)) {
      issues.push(
        `WhatsApp Business Account (WABA) ID (${wabaId}) is an obsolete asset ID and has been blocked. Use ${PAANAGAM_WHATSAPP_CONFIG.wabaId}.`
      );
      wabaId = null;
      whatsappIdsValid = false;
    } else if (
      wabaId === metaAppId ||
      wabaId === KNOWN_PAANAGAM_META_APP_ID ||
      wabaId === whatsappMetaAppId ||
      wabaId === KNOWN_PAANAGAM_WHATSAPP_APP_ID
    ) {
      issues.push(`WhatsApp Business Account (WABA) ID (${wabaId}) cannot equal a Meta App ID.`);
      wabaId = null;
      whatsappIdsValid = false;
    }
  }

  if (phoneId) {
    if (isObsoleteWhatsappAssetId(phoneId)) {
      issues.push(
        `WhatsApp Phone Number ID (${phoneId}) is an obsolete asset ID and has been blocked. Use ${PAANAGAM_WHATSAPP_CONFIG.phoneNumberId}.`
      );
      phoneId = null;
      whatsappIdsValid = false;
    } else if (
      phoneId === metaAppId ||
      phoneId === KNOWN_PAANAGAM_META_APP_ID ||
      phoneId === whatsappMetaAppId ||
      phoneId === KNOWN_PAANAGAM_WHATSAPP_APP_ID
    ) {
      issues.push(`WhatsApp Phone Number ID (${phoneId}) cannot equal a Meta App ID.`);
      phoneId = null;
      whatsappIdsValid = false;
    }
  }

  if (wabaId && phoneId && wabaId === phoneId) {
    issues.push(`WhatsApp WABA ID and Phone Number ID cannot share the same identifier (${wabaId}).`);
    whatsappIdsValid = false;
  }

  const normalizedIgUsername = cleanId(input.instagramUsername)
    ? `@${String(input.instagramUsername).trim().replace(/^@+/, '')}`
    : null;

  return {
    valid: issues.length === 0,
    fbIdValid,
    igIdValid,
    whatsappIdsValid,
    issues,
    sanitized: {
      metaAppId,
      whatsappMetaAppId,
      facebookPageId: fbPageId,
      facebookPageName: cleanId(input.facebookPageName),
      instagramBusinessId: igBusinessId,
      instagramUsername: normalizedIgUsername,
      metaBusinessPortfolioId:
        rawPortfolioId && rawPortfolioId !== metaAppId && rawPortfolioId !== whatsappMetaAppId
          ? rawPortfolioId
          : null,
      wabaId,
      whatsappPhoneNumberId: phoneId,
    },
  };
}
