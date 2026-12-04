import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  canRetryReceiptDelivery,
  canSendWhatsAppMessage,
  isOpeningOfferWindowIst,
  verifyMetaWebhookSignature,
} from '../../shared/whatsapp/whatsappEngine.js';

describe('WhatsApp CRM & Webhook Security Engine', () => {
  it('verifies Meta webhook sha256 signatures', () => {
    const secret = 'meta-app-secret';
    const body = JSON.stringify({ object: 'whatsapp_business_account' });
    const sig =
      'sha256=' + crypto.createHmac('sha256', secret).update(body, 'utf8').digest('hex');

    expect(verifyMetaWebhookSignature(secret, body, sig)).toBe(true);
    expect(verifyMetaWebhookSignature(secret, body, 'sha256=deadbeef')).toBe(false);
  });

  it('enforces human approval, consent, opt-out, and 24h/template compliance', () => {
    expect(
      canSendWhatsAppMessage({
        optedIn: true,
        optedOut: false,
        within24hWindow: true,
        hasApprovedTemplate: false,
        humanApproved: false,
      }).allowed,
    ).toBe(false);

    expect(
      canSendWhatsAppMessage({
        optedIn: true,
        optedOut: true,
        within24hWindow: true,
        hasApprovedTemplate: true,
        humanApproved: true,
      }).allowed,
    ).toBe(false);

    expect(
      canSendWhatsAppMessage({
        optedIn: true,
        optedOut: false,
        within24hWindow: false,
        hasApprovedTemplate: true,
        humanApproved: true,
      }).allowed,
    ).toBe(true);
  });

  it('validates 5-day pre-opening QR campaign window and receipt retry limits', () => {
    expect(isOpeningOfferWindowIst('2026-12-21')).toBe(false);
    expect(isOpeningOfferWindowIst('2026-12-22')).toBe(true);
    expect(canRetryReceiptDelivery(2, 3)).toBe(true);
    expect(canRetryReceiptDelivery(3, 3)).toBe(false);
  });
});
