import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import {
  buildWhatsAppChatLink,
  buildWhatsAppGreetingPresets,
  normalizeWhatsAppPhoneNumber,
  resolveRestaurantWhatsAppNumber,
  resolvePbosWhatsAppNumber,
  validateWhatsAppPhoneNumber,
} from '../src/lib/whatsapp-qr.js';

describe('WhatsApp Chat QR Code Generator Helpers', () => {
  it('normalizes and validates international WhatsApp phone numbers to E.164 digits', () => {
    assert.equal(normalizeWhatsAppPhoneNumber('+91 78717 97171'), '917871797171');
    assert.equal(normalizeWhatsAppPhoneNumber('0091-78717-97171'), '917871797171');

    const ok = validateWhatsAppPhoneNumber('+91 78717 97171');
    assert.equal(ok.valid, true);
    assert.equal(ok.digits, '917871797171');
    assert.equal(ok.formatted, '+91 78717 97171');
    assert.equal(ok.error, null);

    const tooShort = validateWhatsAppPhoneNumber('12345');
    assert.equal(tooShort.valid, false);
    assert.ok(tooShort.error);
  });

  it('builds official wa.me Click-to-Chat URLs with URL-encoded English and Tamil greetings', async () => {
    const plain = buildWhatsAppChatLink('+91 78717 97171');
    assert.equal(plain.valid, true);
    assert.equal(plain.url, 'https://wa.me/917871797171');

    const withGreeting = buildWhatsAppChatLink(
      '+91 78717 97171',
      'வணக்கம் Paanagam! Table booking for 4 guests.'
    );
    assert.equal(withGreeting.valid, true);
    assert.ok(withGreeting.url.startsWith('https://wa.me/917871797171?text='));
    assert.equal(
      decodeURIComponent(withGreeting.url.split('?text=')[1]),
      'வணக்கம் Paanagam! Table booking for 4 guests.'
    );

    // Verify qrcode library generates valid SVG markup from the Click-to-Chat URL
    const svg = await QRCode.toString(withGreeting.url, { type: 'svg', margin: 2 });
    assert.ok(svg.includes('<svg') && svg.includes('</svg>'));
  });

  it('resolves the restaurant WhatsApp number from integrations and falls back to primary location', () => {
    const fromIntegration = resolveRestaurantWhatsAppNumber({
      integrations: [
        {
          id: 1,
          restaurantId: 1,
          provider: 'whatsapp',
          accountIdentity: '+91 78717 97171',
          status: 'connected',
          permissions: [],
          lastSyncAt: null,
          tokenExpiresAt: null,
          metadata: { displayPhoneNumber: '+91 98400 12345' },
        },
      ],
      locations: [],
    });
    assert.equal(fromIntegration, '+91 98400 12345');

    const fromLocation = resolveRestaurantWhatsAppNumber({
      integrations: [],
      locations: [
        {
          id: 1,
          restaurantId: 1,
          name: 'Main Branch',
          address: '3/15 Trichy Rd',
          city: 'Valaiyappatti',
          phone: '+91 78717 97171',
          email: 'owner@example.com',
          openingHours: {},
          isPrimary: true,
        },
      ],
    });
    assert.equal(fromLocation, '+91 78717 97171');

    const presets = buildWhatsAppGreetingPresets('Paanagam');
    assert.ok(presets.length >= 4);
    assert.ok(presets.every((p) => p.message.includes('Paanagam')));
  });
});

it('PBOS QR fails closed for missing, ambiguous or invalid dedicated integration number', () => {
  const integration = { provider: 'whatsapp', accountIdentity: '+1 202 555 0100', metadata: { displayPhoneNumber: '+1 202 555 0101' } };
  assert.equal(resolvePbosWhatsAppNumber(null), '');
  assert.equal(resolvePbosWhatsAppNumber({ integrations: [] }), '');
  assert.equal(resolvePbosWhatsAppNumber({ integrations: [{ ...integration, metadata: {} }] } as any), '');
  assert.equal(resolvePbosWhatsAppNumber({ integrations: [integration, integration] } as any), '');
  assert.equal(resolvePbosWhatsAppNumber({ integrations: [{ ...integration, metadata: { displayPhoneNumber: 'account 12025550101' } }] } as any), '');
  assert.equal(resolvePbosWhatsAppNumber({ integrations: [integration] } as any), '+12025550101');
  assert.equal(buildWhatsAppChatLink(resolvePbosWhatsAppNumber(null)).valid, false);
});
