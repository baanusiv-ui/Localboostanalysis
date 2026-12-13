import type { WorkspaceData } from './api';

export interface WhatsAppPhoneValidation {
  valid: boolean;
  digits: string;
  formatted: string;
  error: string | null;
}

export interface WhatsAppChatLinkResult {
  valid: boolean;
  digits: string;
  url: string;
  error: string | null;
}

export interface WhatsAppGreetingPreset {
  id: string;
  label: string;
  message: string;
}

/**
 * Normalizes a phone number string into E.164 digits without a leading "+" or "00"
 * as required by WhatsApp Click-to-Chat (https://wa.me/<digits>).
 */
export function normalizeWhatsAppPhoneNumber(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  let digits = trimmed.replace(/\D/g, '');
  if (digits.startsWith('00') && digits.length > 10) {
    digits = digits.slice(2);
  }
  return digits;
}

/**
 * Validates that a phone number complies with E.164 digit length (7 to 15 digits)
 * and formats it cleanly for display.
 */
export function validateWhatsAppPhoneNumber(raw: string): WhatsAppPhoneValidation {
  const digits = normalizeWhatsAppPhoneNumber(raw);
  if (!digits) {
    return {
      valid: false,
      digits: '',
      formatted: '',
      error: 'Enter the restaurant WhatsApp phone number including country code (e.g. +91 78717 97171).',
    };
  }
  if (digits.length < 7 || digits.length > 15) {
    return {
      valid: false,
      digits,
      formatted: `+${digits}`,
      error: 'WhatsApp phone number must include country code and be 7 to 15 digits long.',
    };
  }

  let formatted = `+${digits}`;
  if (digits.startsWith('91') && digits.length === 12) {
    formatted = `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }

  return {
    valid: true,
    digits,
    formatted,
    error: null,
  };
}

/**
 * Builds an official WhatsApp Click-to-Chat URL (https://wa.me/<digits>?text=...).
 */
export function buildWhatsAppChatLink(
  phone: string,
  prefilledMessage?: string
): WhatsAppChatLinkResult {
  const validation = validateWhatsAppPhoneNumber(phone);
  if (!validation.valid) {
    return {
      valid: false,
      digits: validation.digits,
      url: '',
      error: validation.error,
    };
  }

  const trimmedMsg = String(prefilledMessage || '').trim();
  const base = `https://wa.me/${validation.digits}`;
  const url = trimmedMsg ? `${base}?text=${encodeURIComponent(trimmedMsg)}` : base;

  return {
    valid: true,
    digits: validation.digits,
    url,
    error: null,
  };
}

/**
 * Extracts the best available WhatsApp phone number for a restaurant from its
 * connected WhatsApp integration or primary location.
 */
export function resolveRestaurantWhatsAppNumber(
  workspace?: Pick<WorkspaceData, 'integrations' | 'locations'> | null,
  fallbackPhone = '+91 78717 97171'
): string {
  const waInt = workspace?.integrations?.find((i) => i.provider === 'whatsapp');
  const candidates = [
    waInt?.metadata?.displayPhoneNumber,
    waInt?.accountIdentity,
    workspace?.locations?.find((l) => l.isPrimary)?.phone,
    workspace?.locations?.[0]?.phone,
    fallbackPhone,
  ];

  for (const candidate of candidates) {
    if (typeof candidate === 'string' && validateWhatsAppPhoneNumber(candidate).valid) {
      return validateWhatsAppPhoneNumber(candidate).formatted;
    }
  }
  return fallbackPhone;
}

export function buildWhatsAppGreetingPresets(restaurantName: string): WhatsAppGreetingPreset[] {
  const safeName = restaurantName.trim() || 'our restaurant';
  return [
    {
      id: 'general',
      label: 'General Chat',
      message: `Vanakkam ${safeName}! I would like to know more about today's specials and timings.`,
    },
    {
      id: 'table',
      label: 'Table Booking',
      message: `Vanakkam ${safeName}! I would like to reserve a table. Guests: , Date & Time: `,
    },
    {
      id: 'takeaway',
      label: 'Takeaway Order',
      message: `Vanakkam ${safeName}! I would like to place a takeaway order from today's menu.`,
    },
    {
      id: 'menu',
      label: 'Request Menu',
      message: `Hi ${safeName}, could you please share today's menu and chef specials?`,
    },
    {
      id: 'bilingual',
      label: 'Tamil + English',
      message: `வணக்கம் ${safeName}! இன்றைய சிறப்பு உணவுகள் மற்றும் ஆர்டர் விவரங்கள் வேண்டும். / Hello, I'd like today's specials.`,
    },
  ];
}

/** PBOS QR codes must use only the dedicated integration's explicit phone number. */
export function resolvePbosWhatsAppNumber(workspace?: Pick<WorkspaceData, 'integrations'> | null): string {
  const integrations = workspace?.integrations?.filter(i => i.provider === 'whatsapp') ?? [];
  if (integrations.length !== 1) return '';
  const number = integrations[0].metadata?.displayPhoneNumber;
  if (typeof number !== 'string' || !/^\+?[\d\s()-]+$/.test(number.trim())) return '';
  const result = validateWhatsAppPhoneNumber(number);
  return result.valid && !result.digits.startsWith('0') ? result.formatted : '';
}
