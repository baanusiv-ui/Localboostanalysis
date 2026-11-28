import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  deriveConversationMetadataTags,
  detectIntentTagsFromText,
  mapIntentToTagKey,
  sortWhatsappConversations,
} from '../src/lib/whatsapp-tags.ts';
import {
  buildWhatsappInboxPayload,
  setWhatsappStorePathForTest,
  updateWhatsappConversationTags,
} from '../src/services/whatsapp-service.ts';
import { buildWhatsappMessageRecord } from '../src/lib/whatsapp.ts';

test('auto-applies Reservation tag from English and Tamil booking messages', () => {
  const enResult = deriveConversationMetadataTags({
    messages: [
      {
        direction: 'inbound',
        body: 'Hi, can we book a table for 6 guests tonight at 8pm?',
        createdAt: '2026-11-25T10:00:00.000Z',
      },
    ],
  });

  assert.equal(enResult.primaryTag.key, 'reservation');
  assert.equal(enResult.primaryTag.label, 'Reservation');
  assert.equal(enResult.primaryTag.source, 'auto_intent');
  assert.equal(enResult.intentPriority, 2);

  const taResult = deriveConversationMetadataTags({
    messages: [
      {
        direction: 'inbound',
        body: 'இன்று இரவு 4 பேருக்கு மேசை முன்பதிவு செய்ய வேண்டும்.',
        createdAt: '2026-11-25T10:05:00.000Z',
      },
    ],
  });

  assert.equal(taResult.primaryTag.key, 'reservation');
  assert.equal(taResult.primaryTag.label, 'Reservation');
});

test('auto-applies Support tag for complaints, help requests, Tamil issues, and escalations', () => {
  const complaintResult = deriveConversationMetadataTags({
    messages: [
      {
        direction: 'inbound',
        body: 'Wrong order delivered and two items are missing, need a refund please.',
        createdAt: '2026-11-25T10:10:00.000Z',
      },
    ],
  });
  assert.equal(complaintResult.primaryTag.key, 'support');
  assert.equal(complaintResult.primaryTag.label, 'Support');
  assert.equal(complaintResult.intentPriority, 1);
  // Also captures secondary Order tag because message references an order
  assert.ok(complaintResult.tagKeys.includes('order'));

  const tamilHelp = deriveConversationMetadataTags({
    messages: [
      {
        direction: 'inbound',
        body: 'எனது பில் தொகையில் பிரச்சனை உள்ளது, உதவி தேவை.',
        createdAt: '2026-11-25T10:12:00.000Z',
      },
    ],
  });
  assert.equal(tamilHelp.primaryTag.key, 'support');

  const escalatedResult = deriveConversationMetadataTags({
    messages: [
      {
        direction: 'inbound',
        body: 'Please call me back soon.',
        escalated: true,
        createdAt: '2026-11-25T10:15:00.000Z',
      },
    ],
    escalated: true,
  });
  assert.equal(escalatedResult.primaryTag.key, 'support');
  assert.equal(escalatedResult.primaryTag.confidence, 'high');
});

test('detects multi-intent conversations and ignores outbound replies for keyword tagging', () => {
  const multi = deriveConversationMetadataTags({
    messages: [
      {
        direction: 'inbound',
        body: 'Can we reserve a table for 4 tonight? Also what is the price of mutton biryani on today menu?',
        createdAt: '2026-11-25T11:00:00.000Z',
      },
      {
        direction: 'outbound',
        body: 'Vanakkam! We can help with your refund or order pickup.',
        createdAt: '2026-11-25T11:02:00.000Z',
      },
    ],
  });

  assert.equal(multi.primaryTag.key, 'reservation');
  assert.deepEqual(multi.tagKeys, ['reservation', 'menu']);
  assert.ok(!multi.tagKeys.includes('support'), 'Outbound words must not trigger inbound tags');
});

test('maps stored intents and falls back to General when no specific intent exists', () => {
  assert.equal(mapIntentToTagKey('complaint'), 'support');
  assert.equal(mapIntentToTagKey('reservation'), 'reservation');
  assert.equal(mapIntentToTagKey('menu_enquiry'), 'menu');
  assert.equal(mapIntentToTagKey('order'), 'order');
  assert.equal(mapIntentToTagKey('enquiry'), 'enquiry');
  assert.equal(mapIntentToTagKey('feedback'), 'feedback');
  assert.equal(mapIntentToTagKey('general'), 'general');

  const fallback = deriveConversationMetadataTags({
    messages: [
      {
        direction: 'inbound',
        body: 'Vanakkam!',
        createdAt: '2026-11-25T09:00:00.000Z',
      },
    ],
  });
  assert.equal(fallback.primaryTag.key, 'general');
  assert.equal(fallback.primaryTag.label, 'General');
  assert.equal(detectIntentTagsFromText('Vanakkam!').length, 0);
});

test('applies manual operator tag additions and removals cleanly', () => {
  const derived = deriveConversationMetadataTags({
    messages: [
      {
        direction: 'inbound',
        body: 'What are your opening hours and parking address?',
        createdAt: '2026-11-25T12:00:00.000Z',
      },
    ],
    override: {
      added: ['reservation'],
      removed: ['enquiry'],
      updatedAt: '2026-11-25T12:05:00.000Z',
    },
  });

  assert.equal(derived.primaryTag.key, 'reservation');
  assert.equal(derived.primaryTag.source, 'manual');
  assert.deepEqual(derived.tagKeys, ['reservation']);
});

test('sorts conversations by recent, intent_priority, tag_alpha, and unread_first', () => {
  const base = [
    {
      id: 'general-newest',
      lastMessageAt: '2026-11-25T14:00:00.000Z',
      unreadCount: 0,
      escalated: false,
      ...deriveConversationMetadataTags({
        messages: [{ direction: 'inbound', body: 'Hello there' }],
      }),
    },
    {
      id: 'reservation-mid',
      lastMessageAt: '2026-11-25T13:00:00.000Z',
      unreadCount: 2,
      escalated: false,
      ...deriveConversationMetadataTags({
        messages: [{ direction: 'inbound', body: 'Book a table for 5 guests' }],
      }),
    },
    {
      id: 'support-oldest',
      lastMessageAt: '2026-11-25T12:00:00.000Z',
      unreadCount: 1,
      escalated: true,
      ...deriveConversationMetadataTags({
        messages: [{ direction: 'inbound', body: 'Need help, wrong order delivered' }],
      }),
    },
    {
      id: 'enquiry-older',
      lastMessageAt: '2026-11-25T12:30:00.000Z',
      unreadCount: 0,
      escalated: false,
      ...deriveConversationMetadataTags({
        messages: [{ direction: 'inbound', body: 'What are your opening hours?' }],
      }),
    },
  ].map((item) => ({
    ...item,
    metadataTags: item.tags,
  }));

  const byRecent = sortWhatsappConversations(base, 'recent');
  assert.deepEqual(
    byRecent.map((c) => c.id),
    ['general-newest', 'reservation-mid', 'enquiry-older', 'support-oldest']
  );

  const byPriority = sortWhatsappConversations(base, 'intent_priority');
  assert.deepEqual(
    byPriority.map((c) => c.id),
    ['support-oldest', 'reservation-mid', 'enquiry-older', 'general-newest']
  );

  const byAlpha = sortWhatsappConversations(base, 'tag_alpha');
  assert.deepEqual(
    byAlpha.map((c) => c.primaryTag.label),
    ['Enquiry', 'General', 'Reservation', 'Support']
  );

  const byUnread = sortWhatsappConversations(base, 'unread_first');
  assert.deepEqual(
    byUnread.map((c) => c.id),
    ['reservation-mid', 'support-oldest', 'enquiry-older', 'general-newest']
  );
});

test('buildWhatsappInboxPayload populates auto-tags and updateWhatsappConversationTags persists overrides', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-intent-tags-'));
  const storeFile = path.join(tmpDir, 'state.json');
  setWhatsappStorePathForTest(storeFile);

  try {
    const messages = [
      buildWhatsappMessageRecord({
        id: 1,
        restaurantId: 901,
        ownerUid: 'owner_test',
        customerPhone: '919840011111',
        customerName: 'Ananya',
        direction: 'inbound',
        body: 'Can we book a dinner table for 4 tonight?',
        deliveryMode: 'meta_webhook',
        status: 'received',
        createdAt: '2026-11-25T10:00:00.000Z',
      }),
      buildWhatsappMessageRecord({
        id: 2,
        restaurantId: 901,
        ownerUid: 'owner_test',
        customerPhone: '919840022222',
        customerName: 'Karthik',
        direction: 'inbound',
        body: 'I need urgent support, my parcel had a missing item.',
        deliveryMode: 'meta_webhook',
        status: 'received',
        createdAt: '2026-11-25T10:05:00.000Z',
      }),
    ];

    const payload = buildWhatsappInboxPayload({
      restaurantId: 901,
      firestoreMessages: messages,
    });

    const ananya = payload.conversations.find((c) => c.customerPhone === '919840011111');
    const karthik = payload.conversations.find((c) => c.customerPhone === '919840022222');

    assert.ok(ananya);
    assert.equal(ananya.primaryTag.label, 'Reservation');
    assert.equal(ananya.intentPriority, 2);

    assert.ok(karthik);
    assert.equal(karthik.primaryTag.label, 'Support');
    assert.equal(karthik.intentPriority, 1);

    const updated = updateWhatsappConversationTags({
      restaurantId: 901,
      customerPhone: '919840011111',
      addTag: 'support',
    });
    assert.equal(updated.primaryTag.key, 'support');
    assert.equal(updated.hasManualTagOverride, true);

    const afterReset = updateWhatsappConversationTags({
      restaurantId: 901,
      customerPhone: '919840011111',
      resetAuto: true,
    });
    assert.equal(afterReset.hasManualTagOverride, false);
  } finally {
    setWhatsappStorePathForTest(null);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
