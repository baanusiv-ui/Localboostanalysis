/**
 * Meta Identity Guard — Phase 7 Rectification
 *
 * Strictly separates and validates all Meta ecosystem identifiers so the Meta App ID
 * (29188659877407279) can NEVER be reused as a Facebook Page ID or Instagram Business ID,
 * and Facebook Page ID can NEVER duplicate Instagram Business Account ID.
 */

export const KNOWN_PAANAGAM_META_APP_ID = (
  process.env.META_APP_ID ||
  process.env.FACEBOOK_APP_ID ||
  '29188659877407279'
).trim();

export interface MetaIdentityInput {
  metaAppId?: string | null;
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
 * Meta Business Portfolio ID, WABA ID, and WhatsApp Phone Number ID are strictly distinct.
 * Strips invalid / misassigned IDs in `sanitized` so Graph API requests never query an App ID as a Page or IG account.
 */
export function validateDistinctMetaIdentities(input: MetaIdentityInput): MetaIdentityValidationResult {
  const metaAppId = cleanId(input.metaAppId) || KNOWN_PAANAGAM_META_APP_ID;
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

  // 1. Facebook Page ID must NOT equal Meta App ID
  if (fbPageId) {
    if (fbPageId === metaAppId || fbPageId === KNOWN_PAANAGAM_META_APP_ID) {
      issues.push(
        `Facebook Page ID (${fbPageId}) matches Meta App ID (${metaAppId}). Meta App ID cannot be used as a Facebook Page ID; re-authorize via Meta OAuth (/me/accounts) to retrieve the real Page ID.`
      );
      fbPageId = null;
      fbIdValid = false;
    } else if (!isValidGraphIdFormat(fbPageId)) {
      issues.push(`Facebook Page ID "${fbPageId}" is not a valid Meta Graph ID.`);
      fbPageId = null;
      fbIdValid = false;
    }
  }

  // 2. Instagram Business Account ID must NOT equal Meta App ID
  if (igBusinessId) {
    if (igBusinessId === metaAppId || igBusinessId === KNOWN_PAANAGAM_META_APP_ID) {
      issues.push(
        `Instagram Business Account ID (${igBusinessId}) matches Meta App ID (${metaAppId}). Query /{facebookPageId}?fields=instagram_business_account to obtain the real IG Business ID.`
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

  // 4. WhatsApp WABA ID and Phone Number ID must not match Meta App ID or each other
  if (wabaId && (wabaId === metaAppId || wabaId === KNOWN_PAANAGAM_META_APP_ID)) {
    issues.push(`WhatsApp Business Account (WABA) ID (${wabaId}) cannot equal Meta App ID (${metaAppId}).`);
    wabaId = null;
    whatsappIdsValid = false;
  }
  if (phoneId && (phoneId === metaAppId || phoneId === KNOWN_PAANAGAM_META_APP_ID)) {
    issues.push(`WhatsApp Phone Number ID (${phoneId}) cannot equal Meta App ID (${metaAppId}).`);
    phoneId = null;
    whatsappIdsValid = false;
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
      facebookPageId: fbPageId,
      facebookPageName: cleanId(input.facebookPageName),
      instagramBusinessId: igBusinessId,
      instagramUsername: normalizedIgUsername,
      metaBusinessPortfolioId: rawPortfolioId && rawPortfolioId !== metaAppId ? rawPortfolioId : null,
      wabaId,
      whatsappPhoneNumberId: phoneId,
    },
  };
}
