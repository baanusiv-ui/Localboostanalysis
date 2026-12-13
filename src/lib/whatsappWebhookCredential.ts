import { decryptCredential } from './crypto.ts';

export function readWhatsappWebhookToken(stored: unknown, strict: boolean): string {
  const usable = (value: unknown) => typeof value === 'string' && value.trim() !== '[REDACTED]' &&
    (!strict || value.trim() !== 'localboost_wa_verify') ? value.trim() : '';
  if (stored && typeof stored === 'object') {
    const record = stored as Record<string, unknown>;
    if (typeof record.encryptedPayload !== 'string' || typeof record.iv !== 'string' || typeof record.authTag !== 'string') return '';
    try {
      const decoded = decryptCredential<{verifyToken?: string}>(record.encryptedPayload, record.iv, record.authTag);
      return usable(decoded.verifyToken);
    } catch { return ''; }
  }
  return usable(stored) || usable(process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN) ||
    usable(process.env.WHATSAPP_VERIFY_TOKEN) || (strict ? '' : 'localboost_wa_verify');
}
