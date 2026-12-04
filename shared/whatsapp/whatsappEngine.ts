import crypto from 'node:crypto';

export function verifyMetaWebhookSignature(
  appSecret: string,
  rawBody: string,
  signatureHeader: string,
): boolean {
  if (!appSecret || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const providedHex = signatureHeader.slice('sha256='.length);
  const expectedHex = crypto
    .createHmac('sha256', appSecret)
    .update(rawBody, 'utf8')
    .digest('hex');

  const a = Buffer.from(providedHex, 'utf8');
  const b = Buffer.from(expectedHex, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function canSendWhatsAppMessage(params: {
  optedIn: boolean;
  optedOut: boolean;
  within24hWindow: boolean;
  hasApprovedTemplate: boolean;
  humanApproved: boolean;
}): { allowed: boolean; reason?: string } {
  if (!params.humanApproved) {
    return { allowed: false, reason: 'Human owner approval is required before sending.' };
  }
  if (!params.optedIn || params.optedOut) {
    return { allowed: false, reason: 'Customer has not opted in or has opted out.' };
  }
  if (!params.within24hWindow && !params.hasApprovedTemplate) {
    return { allowed: false, reason: 'Outside 24h window without an approved template.' };
  }
  return { allowed: true };
}

export function isOpeningOfferWindowIst(dateStrIst: string): boolean {
  // 5 days before 27 December 2026 opening = 2026-12-22
  return dateStrIst >= '2026-12-22' && dateStrIst <= '2026-12-27';
}

export function canRetryReceiptDelivery(retryCount: number, maxRetries = 3): boolean {
  return Number.isInteger(retryCount) && retryCount >= 0 && retryCount < maxRetries;
}
