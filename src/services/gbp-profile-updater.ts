/**
 * Google Business Profile — profile content writer (description + opening hours).
 *
 * Why this exists: LocalBoost could read the profile (sync) and post/reply, but nothing wrote
 * profile content back to Google. This module validates content against Google's profile rules and
 * the owner's own embargo rules, then sends a PATCH through the Business Information API.
 *
 * Safety model:
 *  - Validation is pure and runs before any network call.
 *  - Writes are `simulated` unless the caller explicitly asks for `live` mode.
 *  - Embargoed terms (e.g. the pani puri opening-day reveal) are blocked until the reveal date.
 */

export const GBP_DESCRIPTION_MAX_LENGTH = 750;
export const GBP_PROFILE_TIMEZONE_OFFSET_MINUTES = 330; // Asia/Kolkata (IST), no DST
export const GBP_BUSINESS_INFORMATION_BASE = 'https://mybusinessbusinessinformation.googleapis.com/v1';

/** Opening-day reveal: these terms must not appear in profile content before this IST date. */
export const OPENING_REVEAL_DATE_IST = '2026-12-27';
export const DEFAULT_EMBARGOED_TERMS: readonly string[] = [
  'pani puri',
  'panipuri',
  'pani-puri',
  'pannipuri',
  'பானி பூரி',
];

export const DEFAULT_CAFE_HOURS = { open: '05:00', close: '20:00' } as const;

/** Suggested pre-opening description. Never applied automatically; the owner must preview and confirm. */
export const SUGGESTED_PRE_OPENING_DESCRIPTION =
  'Paanagam is a cafe on Trichy Road, Valayapatty, Namakkal, serving fresh South Indian filter coffee, ' +
  'flavoured teas, Irani chai and bun muska. Open daily from 5:00 AM to 8:00 PM, it is an easy stop for ' +
  'highway travelers and a relaxed spot for locals and students. Wi-Fi, comfortable seating and a ' +
  'family-friendly space. Coffee & Conversations: come for a quick cup, stay for a chat.\n\n' +
  'பானகம் – திருச்சி ரோடு, வளையப்பட்டி, நாமக்கல். சுடச்சுட ஃபில்டர் காபி, ஃபிளேவர்டு டீ, இரானி சாய், ' +
  'பன் மஸ்கா. தினமும் காலை 5 முதல் இரவு 8 மணி வரை.';

export type GbpProfileWriteMode = 'live' | 'simulated';

export interface GbpDailyHours {
  /** 24h "HH:MM" */
  open: string;
  /** 24h "HH:MM" */
  close: string;
}

export interface GbpProfileUpdateInput {
  description?: string;
  /** Same opening hours applied to all seven days. */
  hours?: GbpDailyHours;
}

export interface GbpProfileValidation {
  ok: boolean;
  errors: string[];
  warnings: string[];
  /** Body for the PATCH request. Empty when validation failed. */
  payload: Record<string, unknown>;
  /** Value for the `updateMask` query parameter. */
  updateMask: string;
}

const WEEKDAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'] as const;

/** Current calendar date in IST as YYYY-MM-DD. */
export function istDateString(now: Date): string {
  return new Date(now.getTime() + GBP_PROFILE_TIMEZONE_OFFSET_MINUTES * 60_000).toISOString().slice(0, 10);
}

function parseHm(value: unknown): { hours: number; minutes: number } | null {
  if (typeof value !== 'string') return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) return null;
  return { hours: Number(match[1]), minutes: Number(match[2]) };
}

export function buildRegularHours(hours: GbpDailyHours): {
  periods: Array<{
    openDay: string;
    openTime: { hours: number; minutes: number };
    closeDay: string;
    closeTime: { hours: number; minutes: number };
  }>;
} | null {
  const open = parseHm(hours?.open);
  const close = parseHm(hours?.close);
  if (!open || !close) return null;
  if (open.hours * 60 + open.minutes >= close.hours * 60 + close.minutes) return null;
  return {
    periods: WEEKDAYS.map((day) => ({
      openDay: day,
      openTime: open,
      closeDay: day,
      closeTime: close,
    })),
  };
}

/** Returns the embargoed terms found in `text` (case-insensitive substring match). */
export function findEmbargoedTerms(text: string, terms: readonly string[] = DEFAULT_EMBARGOED_TERMS): string[] {
  const haystack = text.toLowerCase();
  return terms.filter((term) => haystack.includes(term.toLowerCase()));
}

/**
 * Validates profile content. Pure: no network, no secrets.
 * Rules come from Google's profile guidelines (length, no links/HTML, no promotional offers —
 * offers belong in Google Posts) plus the owner's embargo list.
 */
export function validateGbpProfileUpdate(
  input: GbpProfileUpdateInput,
  options: { now?: Date; embargoedTerms?: readonly string[]; revealDateIst?: string } = {}
): GbpProfileValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const payload: Record<string, unknown> = {};
  const maskParts: string[] = [];
  const now = options.now ?? new Date();
  const revealDate = options.revealDateIst ?? OPENING_REVEAL_DATE_IST;
  const embargoed = options.embargoedTerms ?? DEFAULT_EMBARGOED_TERMS;
  const embargoActive = istDateString(now) < revealDate;

  const hasDescription = input.description !== undefined;
  const hasHours = input.hours !== undefined;
  if (!hasDescription && !hasHours) {
    errors.push('Nothing to update: provide a description, opening hours, or both.');
  }

  if (hasDescription) {
    const description = typeof input.description === 'string' ? input.description.trim() : '';
    if (!description) {
      errors.push('Description must be a non-empty string.');
    } else {
      if (description.length > GBP_DESCRIPTION_MAX_LENGTH) {
        errors.push(
          `Description is ${description.length} characters; Google allows at most ${GBP_DESCRIPTION_MAX_LENGTH}.`
        );
      }
      if (/<[a-z/][^>]*>/i.test(description)) {
        errors.push('Description must not contain HTML.');
      }
      if (/(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|in|co|net|org)\b)/i.test(description)) {
        errors.push('Description must not contain links or web addresses.');
      }
      if (/(\d+\s*%\s*off|\bdiscount\b|\bsale\b|\bcoupon\b|\bfree\b.*\boffer\b|\boffer\b)/i.test(description)) {
        errors.push('Description must not contain offers or discounts; publish those as a Google Post instead.');
      }
      if (embargoActive) {
        const hits = findEmbargoedTerms(description, embargoed);
        if (hits.length > 0) {
          errors.push(
            `Description mentions "${hits.join('", "')}", which is held back until ${revealDate} (IST).`
          );
        }
      }
      if (description === description.toUpperCase() && /[A-Z]{12,}/.test(description)) {
        warnings.push('Description is mostly capital letters; Google may treat this as spam.');
      }
      if (errors.length === 0) {
        payload.profile = { description };
        maskParts.push('profile.description');
      }
    }
  }

  if (hasHours) {
    const regularHours = input.hours ? buildRegularHours(input.hours) : null;
    if (!regularHours) {
      errors.push('Opening hours must be 24h "HH:MM" values with the opening time before the closing time.');
    } else {
      payload.regularHours = regularHours;
      maskParts.push('regularHours');
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors, warnings, payload: {}, updateMask: '' };
  }
  return { ok: true, errors, warnings, payload, updateMask: maskParts.join(',') };
}

/** Accepts "locations/123" or a bare numeric id; rejects anything that could alter the request path. */
export function normalizeLocationResource(raw: string | null | undefined): string | null {
  const value = String(raw ?? '').trim();
  const match = /^(?:locations\/)?(\d{5,30})$/.exec(value);
  return match ? `locations/${match[1]}` : null;
}

export interface GbpProfileWriteResult {
  mode: GbpProfileWriteMode;
  applied: boolean;
  locationResource: string;
  updateMask: string;
  payload: Record<string, unknown>;
  warnings: string[];
  /** Present in live mode when Google answered. */
  googleStatus?: number;
}

export class GbpProfileWriteError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GbpProfileWriteError';
    this.status = status;
  }
}

/**
 * Sends validated profile content to Google. In `simulated` mode nothing leaves the server.
 * Throws GbpProfileWriteError on validation failure or a non-2xx Google response.
 */
export async function writeGbpProfile(params: {
  mode: GbpProfileWriteMode;
  locationResource: string | null | undefined;
  input: GbpProfileUpdateInput;
  getAccessToken?: () => Promise<string>;
  fetchImpl?: typeof fetch;
  now?: Date;
  embargoedTerms?: readonly string[];
}): Promise<GbpProfileWriteResult> {
  const validation = validateGbpProfileUpdate(params.input, {
    now: params.now,
    embargoedTerms: params.embargoedTerms,
  });
  if (!validation.ok) {
    throw new GbpProfileWriteError(validation.errors.join(' '), 422);
  }

  const locationResource = normalizeLocationResource(params.locationResource);
  if (!locationResource) {
    throw new GbpProfileWriteError('No valid Google Business Profile location is connected.', 409);
  }

  const base: GbpProfileWriteResult = {
    mode: params.mode,
    applied: false,
    locationResource,
    updateMask: validation.updateMask,
    payload: validation.payload,
    warnings: validation.warnings,
  };

  if (params.mode !== 'live') return base;

  if (!params.getAccessToken) {
    throw new GbpProfileWriteError('Live mode needs a Google access token provider.', 500);
  }
  const token = await params.getAccessToken();
  const fetchImpl = params.fetchImpl ?? fetch;
  const url = `${GBP_BUSINESS_INFORMATION_BASE}/${locationResource}?updateMask=${encodeURIComponent(
    validation.updateMask
  )}`;
  const res = await fetchImpl(url, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(validation.payload),
  });

  if (!res.ok) {
    // Google error bodies can echo request content; keep only a short, token-free excerpt.
    const excerpt = (await res.text().catch(() => '')).replace(/Bearer\s+\S+/gi, '[redacted]').slice(0, 200);
    throw new GbpProfileWriteError(`Google Business Profile update failed (${res.status}): ${excerpt}`, 502);
  }

  return { ...base, applied: true, googleStatus: res.status };
}
