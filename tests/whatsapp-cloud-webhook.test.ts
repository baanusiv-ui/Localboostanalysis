import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearProcessedWhatsAppCloudMessageIds,
  extractWhatsAppCloudWebhookEvent,
  getWhatsAppCloudConfig,
  probeWhatsAppCloudAccountAndTemplates,
  processWhatsAppCloudWebhookEvent,
  verifyWhatsAppCloudWebhookGet,
} from '../src/services/whatsapp-cloud-webhook.ts';
import {
  drainPendingWebhookMessages,
  enqueuePendingWebhookMessages,
  parseMetaWebhookPayload,
  resolveEffectiveWhatsappPhoneNumberId,
  registerRuntimeWhatsappWebhookConfig,
} from '../src/lib/whatsapp.ts';
import {
  buildWhatsappInboxPayload,
  recordExternalCloudOutboundReply,
} from '../src/services/whatsapp-service.ts';

test('getWhatsAppCloudConfig resolves non-secret account defaults and reads secrets strictly from env', () => {
  const cfg = getWhatsAppCloudConfig({});
  assert.equal(cfg.phoneNumberId, '1538899789298059');
  assert.equal(cfg.businessAccountId, '1153607770460877');
  assert.equal(cfg.metaBusinessId, '1220162205109484');
  assert.equal(cfg.displayNumber, '919488713616');
  assert.equal(cfg.apiVersion, 'v27.0');
  assert.equal(cfg.accessToken, '');
  assert.equal(cfg.verifyToken, '');
  assert.equal(resolveEffectiveWhatsappPhoneNumberId('1353107624562971', ''), '1538899789298059');
  assert.equal(resolveEffectiveWhatsappPhoneNumberId('779454168588200', ''), '1538899789298059');
  assert.equal(resolveEffectiveWhatsappPhoneNumberId('', ''), '1538899789298059');
});

test('GET /webhook verifies hub.challenge strictly against WHATSAPP_VERIFY_TOKEN', () => {
  const missingEnv = verifyWhatsAppCloudWebhookGet({
    mode: 'subscribe',
    verifyToken: 'any_token',
    challenge: '123456',
    env: {},
  });
  assert.equal(missingEnv.ok, false);
  assert.equal(missingEnv.status, 403);

  const wrongToken = verifyWhatsAppCloudWebhookGet({
    mode: 'subscribe',
    verifyToken: 'wrong_token',
    challenge: '123456',
    env: { WHATSAPP_VERIFY_TOKEN: 'expected_secret_token' },
  });
  assert.equal(wrongToken.ok, false);
  assert.equal(wrongToken.status, 403);

  const valid = verifyWhatsAppCloudWebhookGet({
    mode: 'subscribe',
    verifyToken: 'expected_secret_token',
    challenge: 'challenge_echo_9988',
    env: { WHATSAPP_VERIFY_TOKEN: 'expected_secret_token' },
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.status, 200);
  assert.equal(valid.body, 'challenge_echo_9988');
});

test('POST /webhook acknowledges status webhooks immediately without calling Gemini or Meta Graph API', async () => {
  clearProcessedWhatsAppCloudMessageIds();
  let calledGemini = false;
  let calledGraph = false;

  const statusPayload = {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '1153607770460877',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: {
                display_phone_number: '919488713616',
                phone_number_id: '1538899789298059',
              },
              statuses: [
                {
                  id: 'wamid.status_1',
                  status: 'delivered',
                  timestamp: '1763700000',
                  recipient_id: '919840011223',
                },
              ],
            },
          },
        ],
      },
    ],
  };

  const extracted = extractWhatsAppCloudWebhookEvent(statusPayload, {});
  assert.equal(extracted.isStatusOnly, true);
  assert.equal(extracted.statusCount, 1);
  assert.equal(extracted.textMessage, null);

  const result = await processWhatsAppCloudWebhookEvent({
    payload: statusPayload,
    env: { WHATSAPP_ACCESS_TOKEN: 'test-token' },
    generateReply: async () => {
      calledGemini = true;
      return 'Should not run';
    },
    fetchImpl: async () => {
      calledGraph = true;
      return new Response('{}', { status: 200 });
    },
  });

  assert.equal(result.kind, 'status_update');
  assert.equal(result.acknowledged, true);
  assert.equal(calledGemini, false);
  assert.equal(calledGraph, false);
});

test('POST /webhook routes incoming text message to Gemini and sends reply via Meta Cloud API v27.0', async () => {
  clearProcessedWhatsAppCloudMessageIds();

  let capturedUrl = '';
  let capturedAuth = '';
  let capturedBody: any = null;
  let geminiInput = '';

  const textPayload = {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '1153607770460877',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: {
                display_phone_number: '919488713616',
                phone_number_id: '1538899789298059',
              },
              contacts: [{ profile: { name: 'Karthik' }, wa_id: '919840011223' }],
              messages: [
                {
                  from: '919840011223',
                  id: 'wamid.inbound_text_1',
                  timestamp: '1763700100',
                  type: 'text',
                  text: { body: 'Vanakkam! Is Paanagam open today for dinner?' },
                },
              ],
            },
          },
        ],
      },
    ],
  };

  const result = await processWhatsAppCloudWebhookEvent({
    payload: textPayload,
    env: {
      WHATSAPP_ACCESS_TOKEN: 'live_env_token_placeholder',
      WHATSAPP_PHONE_NUMBER_ID: '1538899789298059',
      WHATSAPP_GRAPH_API_VERSION: 'v27.0',
    },
    generateReply: async ({ messageText, senderName }) => {
      geminiInput = `${senderName}:${messageText}`;
      return 'Vanakkam Karthik! Yes, Paanagam is open for dinner today. Share your preferred time and party size to reserve.';
    },
    fetchImpl: async (input, init) => {
      capturedUrl = String(input);
      const headers = (init?.headers || {}) as Record<string, string>;
      capturedAuth = headers.Authorization || '';
      capturedBody = JSON.parse(String(init?.body || '{}'));
      return new Response(
        JSON.stringify({
          messaging_product: 'whatsapp',
          messages: [{ id: 'wamid.outbound_reply_1' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  assert.equal(result.kind, 'text_replied');
  assert.equal(result.acknowledged, true);
  assert.equal(result.sendResult?.sent, true);
  assert.equal(result.sendResult?.messageId, 'wamid.outbound_reply_1');
  assert.equal(geminiInput, 'Karthik:Vanakkam! Is Paanagam open today for dinner?');
  assert.equal(capturedUrl, 'https://graph.facebook.com/v27.0/1538899789298059/messages');
  assert.equal(capturedAuth, 'Bearer live_env_token_placeholder');
  assert.equal(capturedBody.to, '919840011223');
  assert.equal(capturedBody.type, 'text');
  assert.equal(capturedBody.context?.message_id, 'wamid.inbound_text_1');
  assert.ok(capturedBody.text?.body?.includes('Vanakkam Karthik!'));
});

test('POST /webhook handles missing WHATSAPP_ACCESS_TOKEN cleanly without crashing', async () => {
  clearProcessedWhatsAppCloudMessageIds();

  let fetchCalled = false;
  const textPayload = {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '1153607770460877',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: {
                display_phone_number: '919488713616',
                phone_number_id: '1538899789298059',
              },
              messages: [
                {
                  from: '919840011223',
                  id: 'wamid.missing_token_1',
                  type: 'text',
                  text: { body: 'Menu please' },
                },
              ],
            },
          },
        ],
      },
    ],
  };

  const result = await processWhatsAppCloudWebhookEvent({
    payload: textPayload,
    env: {
      WHATSAPP_PHONE_NUMBER_ID: '1538899789298059',
      WHATSAPP_GRAPH_API_VERSION: 'v27.0',
      WHATSAPP_ACCESS_TOKEN: '',
    },
    fetchImpl: async () => {
      fetchCalled = true;
      return new Response('{}', { status: 200 });
    },
  });

  assert.equal(result.kind, 'error');
  assert.equal(result.acknowledged, true);
  assert.equal(result.sendResult?.sent, false);
  assert.match(result.reason || '', /WHATSAPP_ACCESS_TOKEN/i);
  assert.equal(fetchCalled, false);
});

test('probeWhatsAppCloudAccountAndTemplates fetches live phone metadata and approved templates via Graph API v27.0', async () => {
  const requestedUrls: string[] = [];

  const result = await probeWhatsAppCloudAccountAndTemplates({
    phoneNumberId: '1538899789298059',
    wabaId: '1153607770460877',
    apiVersion: 'v27.0',
    accessToken: 'live_test_token_value',
    fetchImpl: async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes('/1538899789298059?fields=')) {
        return new Response(
          JSON.stringify({
            id: '1538899789298059',
            display_phone_number: '+91 94887 13616',
            verified_name: 'Paanagam Messaging',
            quality_rating: 'GREEN',
            status: 'CONNECTED',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          data: [
            { name: 'hello_world', language: 'en_US', status: 'APPROVED', category: 'UTILITY' },
            { name: 'draft_promo', language: 'en_US', status: 'PENDING', category: 'MARKETING' },
            { name: 'table_confirm', language: 'en_IN', status: 'APPROVED', category: 'UTILITY' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  assert.equal(result.cloudApiConnected, true);
  assert.equal(result.phoneNumberId, '1538899789298059');
  assert.equal(result.wabaId, '1153607770460877');
  assert.equal(result.displayPhoneNumber, '+91 94887 13616');
  assert.equal(result.verifiedName, 'Paanagam Messaging');
  assert.equal(result.qualityRating, 'GREEN');
  assert.equal(result.approvedTemplates.length, 2);
  assert.deepEqual(
    result.approvedTemplates.map((t) => t.name),
    ['hello_world', 'table_confirm']
  );
  assert.equal(requestedUrls.length, 2);
  assert.ok(requestedUrls[0].startsWith('https://graph.facebook.com/v27.0/1538899789298059?fields='));
  assert.ok(requestedUrls[1].startsWith('https://graph.facebook.com/v27.0/1153607770460877/message_templates'));
});

test('probeWhatsAppCloudAccountAndTemplates returns clean fallback without calling fetch when token is missing', async () => {
  let fetchCalled = false;
  const result = await probeWhatsAppCloudAccountAndTemplates({
    phoneNumberId: '1538899789298059',
    wabaId: '1153607770460877',
    accessToken: '',
    env: {},
    fetchImpl: async () => {
      fetchCalled = true;
      return new Response('{}', { status: 200 });
    },
  });

  assert.equal(result.cloudApiConnected, false);
  assert.equal(fetchCalled, false);
  assert.match(result.error || '', /WHATSAPP_ACCESS_TOKEN/i);
});

test('queued webhook messages drain for Phone ID 1538899789298059 and outbound Cloud API replies persist idempotently', async () => {
  const parsed = parseMetaWebhookPayload({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '1153607770460877',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: {
                display_phone_number: '919488713616',
                phone_number_id: '1538899789298059',
              },
              contacts: [{ profile: { name: 'Meenakshi' }, wa_id: '919840099887' }],
              messages: [
                {
                  from: '919840099887',
                  id: 'wamid.queued_fetch_chat_1',
                  timestamp: '1763700500',
                  type: 'text',
                  text: { body: 'Do you have filter coffee available now?' },
                },
              ],
            },
          },
        ],
      },
    ],
  });

  const queuedCount = enqueuePendingWebhookMessages(parsed.messages);
  assert.equal(queuedCount, 1);
  assert.equal(drainPendingWebhookMessages({restaurantId:999401,phoneNumberId:'1538899789298059'}).length,0);
  registerRuntimeWhatsappWebhookConfig({restaurantId:999401,phoneNumberId:'1538899789298059'});

  const drained = drainPendingWebhookMessages({
    restaurantId: 999401,
    phoneNumberId: '1538899789298059',
  });
  assert.equal(drained.length, 1);
  assert.equal(drained[0].customerPhone, '919840099887');
  assert.equal(drained[0].body, 'Do you have filter coffee available now?');

  const firstOutbound = await recordExternalCloudOutboundReply({
    restaurantId: 999401,
    customerPhone: '919840099887',
    customerName: 'Meenakshi',
    body: 'Vanakkam Meenakshi! Yes, fresh filter coffee is available now.',
    wamid: 'wamid.cloud_reply_unique_1',
  });
  const duplicateOutbound = await recordExternalCloudOutboundReply({
    restaurantId: 999401,
    customerPhone: '919840099887',
    customerName: 'Meenakshi',
    body: 'Vanakkam Meenakshi! Yes, fresh filter coffee is available now.',
    wamid: 'wamid.cloud_reply_unique_1',
  });

  assert.ok(firstOutbound);
  assert.equal(duplicateOutbound?.id, firstOutbound?.id);

  const inbox = buildWhatsappInboxPayload({
    restaurantId: 999401,
    firestoreMessages: [],
  });
  assert.equal(inbox.conversations.length, 1);
  assert.equal(inbox.conversations[0].customerPhone, '919840099887');
  assert.equal(inbox.messages.length, 1);
});
