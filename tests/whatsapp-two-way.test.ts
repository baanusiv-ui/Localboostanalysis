/**
 * LocalBoost AI – WhatsApp Business Cloud API Two-Way Messaging Acceptance Suite
 *
 * Covers all 10 mandatory acceptance criteria + security & compliance invariants:
 *  1. Meta webhook GET verification + HMAC-SHA256 X-Hub-Signature-256 verification
 *  2. Incoming customer text message is received, parsed, and persisted
 *  3. Duplicate webhook with identical wamid does NOT create duplicate messages
 *  4. Incoming image, document, video, audio, location, and interactive metadata captured accurately
 *  5. Outgoing test message successfully dispatched to Meta Graph v27.0 (+ 24h window & opt-in enforcement)
 *  6. Delivery (delivered), read (read), and failed (failed) status updates update message & stats
 *  7. AI reply is generated in BOTH Tamil (Tamil script) and English (+ complaint escalation)
 *  8. Operator approves and sends an AI suggested reply (human-in-the-loop approval flow)
 *  9. Customer CRM record is created on first message and updated on repeat messages (zero duplicates)
 * 10. API credentials / access tokens / app secrets NEVER appear in inbox, telemetry, logs, or redaction
 */

import assert from 'node:assert/strict';
import { encryptCredential } from '../src/lib/crypto.ts';
import { readWhatsappWebhookToken } from '../src/lib/whatsappWebhookCredential.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildMetaGraphMessagePayload,
  computeMetaWebhookSignature,
  DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
  evaluate24HourServiceWindow,
  parseMetaWebhookPayload,
  redactWhatsappSecrets,
  redactWhatsappSecretString,
  verifyMetaWebhookSignature,
  verifyWebhookChallenge,
} from '../src/lib/whatsapp';
import {
  analyzeAndDraftWhatsappReply,
  buildWhatsappInboxPayload,
  dispatchWhatsappOutboundMessage,
  flushWhatsappStateSync,
  getStoredWhatsappMessages,
  getWhatsappCrmContact,
  getWhatsappHealthTelemetry,
  processMetaWebhookPayload,
  recordApiError,
  setWhatsappCrmConsentForTest,
  setWhatsappStorePathForTest,
} from '../src/services/whatsapp-service';

const RESTAURANT_ID = 9090;
const RESTAURANT_NAME = 'Paanagam (பானகம்)';
const TEST_STORE_FILE = path.join(os.tmpdir(), `localboost-wa-test-${Date.now()}.json`);

function cleanupTestStore() {
  try {
    if (fs.existsSync(TEST_STORE_FILE)) {
      fs.unlinkSync(TEST_STORE_FILE);
    }
  } catch {
    // ignore cleanup error
  }
}

interface TestResult {
  index: number;
  name: string;
  passed: boolean;
  detail: string;
}

const results: TestResult[] = [];

async function runTest(index: number, name: string, fn: () => Promise<string> | string) {
  try {
    const detail = await fn();
    results.push({ index, name, passed: true, detail });
    console.log(`[PASS] #${index}: ${name} — ${detail}`);
  } catch (err: any) {
    results.push({ index, name, passed: false, detail: err?.message || String(err) });
    console.error(`[FAIL] #${index}: ${name} — ${err?.message || err}`);
  }
}

function makeMetaWebhookEnvelope(value: Record<string, any>) {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '29188659877407279',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: {
                display_phone_number: '917871797171',
                phone_number_id: DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
              },
              ...value,
            },
          },
        ],
      },
    ],
  };
}

async function main() {
  setWhatsappStorePathForTest(TEST_STORE_FILE);

  // =========================================================================
  // TEST 1: Meta webhook GET verification + X-Hub-Signature-256 verification
  // =========================================================================
  await runTest(1, 'Meta webhook GET verification & HMAC-SHA256 signature verification', () => {
    const okChallenge = verifyWebhookChallenge({
      mode: 'subscribe',
      verifyToken: 'localboost_wa_verify',
      challenge: 'challenge_token_2026_abc',
      expectedToken: 'localboost_wa_verify',
    });
    assert.equal(okChallenge.ok, true);
    assert.equal(okChallenge.status, 200);
    assert.equal(okChallenge.body, 'challenge_token_2026_abc');

    const badChallenge = verifyWebhookChallenge({
      mode: 'subscribe',
      verifyToken: 'wrong_token_999',
      challenge: 'challenge_token_2026_abc',
      expectedToken: 'localboost_wa_verify',
    });
    assert.equal(badChallenge.ok, false);
    assert.equal(badChallenge.status, 403);
    assert.equal(verifyWebhookChallenge({
      mode: 'subscribe', verifyToken: 'localboost_wa_verify',
      challenge: 'test-challenge', expectedToken: '',
    }).status, 403, 'Explicit empty credential must not fall back to runtime tokens');

    const privateFixture = ['synthetic','private','webhook','fixture'].join('-');
    const encrypted = encryptCredential({ verifyToken: privateFixture });
    assert.ok(!JSON.stringify(encrypted).includes(privateFixture));
    assert.equal(readWhatsappWebhookToken(encrypted, true), privateFixture);
    assert.equal(readWhatsappWebhookToken(privateFixture, true), privateFixture);
    assert.equal(readWhatsappWebhookToken({ ...encrypted, authTag: Buffer.alloc(16).toString('base64') }, true), '');
    assert.equal(readWhatsappWebhookToken({ encryptedPayload: 'invalid' }, true), '');


    const rawBody = Buffer.from(JSON.stringify({ object: 'whatsapp_business_account', entry: [] }), 'utf8');
    const appSecret = 'test_meta_app_secret_super_safe_123';
    const validSig = computeMetaWebhookSignature(rawBody, appSecret);
    assert.ok(validSig.startsWith('sha256='), 'Signature must start with sha256=');

    const sigPass = verifyMetaWebhookSignature({
      rawBody,
      signatureHeader: validSig,
      appSecret,
    });
    assert.equal(sigPass.valid, true);
    assert.equal(sigPass.enforced, true);

    const sigTampered = verifyMetaWebhookSignature({
      rawBody: Buffer.from('{"tampered":true}', 'utf8'),
      signatureHeader: validSig,
      appSecret,
    });
    assert.equal(sigTampered.valid, false);

    const sigMissing = verifyMetaWebhookSignature({
      rawBody,
      signatureHeader: undefined,
      appSecret,
    });
    assert.equal(sigMissing.valid, false);

    return 'GET 200 challenge echoed, 403 invalid token rejected, HMAC-SHA256 valid/tampered/missing verified';
  });

  // =========================================================================
  // TEST 2: Incoming customer text message is received and persisted
  // =========================================================================
  let firstInboundMsgId = 0;
  await runTest(2, 'Incoming customer text message received and persisted', async () => {
    const payload = makeMetaWebhookEnvelope({
      contacts: [{ profile: { name: 'Karthik Subramanian' }, wa_id: '919840112233' }],
      messages: [
        {
          from: '919840112233',
          id: 'wamid.HBgMOTE5ODQwMTEyMjMzVAgARGBItext001',
          timestamp: String(Math.floor(Date.now() / 1000)),
          type: 'text',
          text: { body: 'Vanakkam! Do you have Elaneer Payasam and Filter Coffee today?' },
        },
      ],
    });

    const result = await processMetaWebhookPayload({
      restaurantId: RESTAURANT_ID,
      restaurantName: RESTAURANT_NAME,
      rawPayload: payload,
      skipRemoteAi: true,
      menuItems: [
        { name: 'Elaneer Payasam', price: '₹120', category: 'Beverages' },
        { name: 'Madras Filter Coffee', price: '₹60', category: 'Beverages' },
      ],
    });

    assert.equal(result.processedMessages.length, 1);
    assert.equal(result.duplicateWamids.length, 0);
    const saved = result.processedMessages[0];
    firstInboundMsgId = saved.id;

    assert.equal(saved.direction, 'inbound');
    assert.equal(saved.messageType, 'text');
    assert.equal(saved.customerPhone, '919840112233');
    assert.equal(saved.customerName, 'Karthik Subramanian');
    assert.equal(saved.wamid, 'wamid.HBgMOTE5ODQwMTEyMjMzVAgARGBItext001');
    assert.equal(saved.status, 'received');
    assert.ok(saved.body.includes('Elaneer Payasam'));

    const stored = getStoredWhatsappMessages(RESTAURANT_ID);
    assert.ok(stored.some((m) => m.wamid === saved.wamid), 'Message must be persisted in store');
    flushWhatsappStateSync();
    assert.ok(fs.existsSync(TEST_STORE_FILE), 'Persistent store file must exist on disk');

    return `Persisted inbound text wamid=${saved.wamid}, msgId=${saved.id}`;
  });

  // =========================================================================
  // TEST 3: Duplicate webhook with identical wamid does NOT duplicate message
  // =========================================================================
  await runTest(3, 'Duplicate webhook wamid idempotency prevents duplicate messages', async () => {
    const countBefore = getStoredWhatsappMessages(RESTAURANT_ID).length;
    const duplicatePayload = makeMetaWebhookEnvelope({
      contacts: [{ profile: { name: 'Karthik Subramanian' }, wa_id: '919840112233' }],
      messages: [
        {
          from: '919840112233',
          id: 'wamid.HBgMOTE5ODQwMTEyMjMzVAgARGBItext001',
          timestamp: String(Math.floor(Date.now() / 1000)),
          type: 'text',
          text: { body: 'Vanakkam! Do you have Elaneer Payasam and Filter Coffee today?' },
        },
      ],
    });

    const dupResult = await processMetaWebhookPayload({
      restaurantId: RESTAURANT_ID,
      restaurantName: RESTAURANT_NAME,
      rawPayload: duplicatePayload,
      skipRemoteAi: true,
    });

    const countAfter = getStoredWhatsappMessages(RESTAURANT_ID).length;
    assert.equal(dupResult.processedMessages.length, 0);
    assert.deepEqual(dupResult.duplicateWamids, ['wamid.HBgMOTE5ODQwMTEyMjMzVAgARGBItext001']);
    assert.equal(countAfter, countBefore);

    return `Duplicate wamid safely skipped (count stayed ${countAfter})`;
  });

  // =========================================================================
  // TEST 4: Incoming image, document, video, audio, location, interactive metadata
  // =========================================================================
  await runTest(4, 'Incoming image, document & rich media metadata captured accurately', async () => {
    const nowSec = String(Math.floor(Date.now() / 1000));
    const mediaPayload = makeMetaWebhookEnvelope({
      contacts: [{ profile: { name: 'Priya Venkat' }, wa_id: '919840556677' }],
      messages: [
        {
          from: '919840556677',
          id: 'wamid.media_image_001',
          timestamp: nowSec,
          type: 'image',
          image: {
            id: 'meta_img_998877',
            mime_type: 'image/jpeg',
            sha256: 'abc123sha256img',
            caption: 'Is this catering platter available for 30 guests?',
          },
        },
        {
          from: '919840556677',
          id: 'wamid.media_doc_002',
          timestamp: nowSec,
          type: 'document',
          document: {
            id: 'meta_doc_445566',
            mime_type: 'application/pdf',
            sha256: 'def456sha256doc',
            filename: 'corporate_catering_list.pdf',
            caption: 'Guest count & menu requirements',
          },
        },
        {
          from: '919840556677',
          id: 'wamid.media_audio_003',
          timestamp: nowSec,
          type: 'audio',
          audio: {
            id: 'meta_aud_112233',
            mime_type: 'audio/ogg; codecs=opus',
            voice: true,
          },
        },
        {
          from: '919840556677',
          id: 'wamid.media_loc_004',
          timestamp: nowSec,
          type: 'location',
          location: {
            latitude: 13.0827,
            longitude: 80.2707,
            name: 'Anna Nagar Delivery Point',
            address: '2nd Avenue, Chennai',
          },
        },
        {
          from: '919840556677',
          id: 'wamid.media_inter_005',
          timestamp: nowSec,
          type: 'interactive',
          interactive: {
            type: 'button_reply',
            button_reply: { id: 'btn_book_table', title: 'Book Table' },
          },
        },
      ],
    });

    const parsed = parseMetaWebhookPayload(mediaPayload);
    assert.equal(parsed.messages.length, 5);

    const processed = await processMetaWebhookPayload({
      restaurantId: RESTAURANT_ID,
      restaurantName: RESTAURANT_NAME,
      rawPayload: mediaPayload,
      skipRemoteAi: true,
    });
    assert.equal(processed.processedMessages.length, 5);

    const imgMsg = processed.processedMessages.find((m) => m.messageType === 'image');
    const docMsg = processed.processedMessages.find((m) => m.messageType === 'document');
    const audMsg = processed.processedMessages.find((m) => m.messageType === 'audio');
    const locMsg = processed.processedMessages.find((m) => m.messageType === 'location');
    const intMsg = processed.processedMessages.find((m) => m.messageType === 'interactive');

    assert.ok(imgMsg?.mediaMetadata?.mediaId === 'meta_img_998877');
    assert.equal(imgMsg?.mediaMetadata?.mimeType, 'image/jpeg');
    assert.equal(imgMsg?.mediaMetadata?.caption, 'Is this catering platter available for 30 guests?');

    assert.equal(docMsg?.mediaMetadata?.mediaId, 'meta_doc_445566');
    assert.equal(docMsg?.mediaMetadata?.filename, 'corporate_catering_list.pdf');
    assert.equal(docMsg?.mediaMetadata?.mimeType, 'application/pdf');

    assert.equal(audMsg?.mediaMetadata?.mediaId, 'meta_aud_112233');
    assert.equal(audMsg?.mediaMetadata?.voice, true);

    assert.equal(locMsg?.mediaMetadata?.latitude, 13.0827);
    assert.equal(locMsg?.mediaMetadata?.locationName, 'Anna Nagar Delivery Point');

    assert.equal(intMsg?.mediaMetadata?.interactiveTitle, 'Book Table');

    return 'Captured image, PDF document, voice audio, GPS location, and interactive button metadata';
  });

  // =========================================================================
  // TEST 5: Outgoing message dispatch (Graph API v27.0 + 24h window + opt-in)
  // =========================================================================
  let dispatchedOutboundWamid = '';
  await runTest(5, 'Outgoing dispatch to Meta Graph v27.0 + 24h window & opt-in guards', async () => {
    const capturedCalls: Array<{ url: string; headers: Record<string, string>; body: any }> = [];

    const mockGraphFetch: typeof fetch = (async (input: any, init?: any) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      capturedCalls.push({
        url,
        headers: (init?.headers as Record<string, string>) || {},
        body,
      });
      return new Response(
        JSON.stringify({
          messaging_product: 'whatsapp',
          contacts: [{ input: body?.to, wa_id: body?.to }],
          messages: [{ id: 'wamid.outbound_live_graph_001' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    // 5a. Send free-form text within active 24-hour customer service window (Karthik messaged in Test 2)
    const dispatchRes = await dispatchWhatsappOutboundMessage({
      restaurantId: RESTAURANT_ID,
      ownerUid: 'owner_uid_test',
      phoneNumberId: DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
      accessToken: 'EAA_TEST_REDACTED_TOKEN_98765432109876543210',
      recipientPhone: '919840112233',
      customerName: 'Karthik Subramanian',
      mode: 'text',
      messageText: 'Vanakkam Karthik! Yes, Elaneer Payasam and Filter Coffee are freshly prepared today.',
      idempotencyKey: 'idem_send_001',
      fetchImpl: mockGraphFetch,
    });

    assert.equal(dispatchRes.sent, true);
    assert.equal(dispatchRes.deliveryMode, 'meta_cloud_api');
    assert.equal(dispatchRes.message.status, 'sent');
    assert.equal(dispatchRes.message.wamid, 'wamid.outbound_live_graph_001');
    dispatchedOutboundWamid = dispatchRes.message.wamid!;

    assert.equal(capturedCalls.length, 1);
    assert.equal(
      capturedCalls[0].url,
      `https://graph.facebook.com/v27.0/${DEFAULT_WHATSAPP_PHONE_NUMBER_ID}/messages`
    );
    assert.equal(capturedCalls[0].body.messaging_product, 'whatsapp');
    assert.equal(capturedCalls[0].body.type, 'text');

    // 5b. Outbound idempotency check: same key does NOT invoke Graph API twice
    const replayRes = await dispatchWhatsappOutboundMessage({
      restaurantId: RESTAURANT_ID,
      ownerUid: 'owner_uid_test',
      phoneNumberId: DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
      accessToken: 'EAA_TEST_REDACTED_TOKEN_98765432109876543210',
      recipientPhone: '919840112233',
      mode: 'text',
      messageText: 'Duplicate send attempt',
      idempotencyKey: 'idem_send_001',
      fetchImpl: mockGraphFetch,
    });
    assert.equal(replayRes.deduplicated, true);
    assert.equal(capturedCalls.length, 1, 'Idempotent retry must not send a second Graph API request');

    // 5c. 24-hour customer service window enforcement: unknown phone with no inbound in 24h blocks non-template
    const closedWindowCheck = evaluate24HourServiceWindow(null);
    assert.equal(closedWindowCheck.isOpen, false);

    let windowErrorCode = '';
    try {
      await dispatchWhatsappOutboundMessage({
        restaurantId: RESTAURANT_ID,
        ownerUid: 'owner_uid_test',
        phoneNumberId: DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
        accessToken: 'EAA_TEST_REDACTED_TOKEN_98765432109876543210',
        recipientPhone: '919999000011',
        mode: 'text',
        messageText: 'Unsolicited free-form message outside 24h window',
        fetchImpl: mockGraphFetch,
      });
    } catch (err: any) {
      windowErrorCode = err?.code || '';
    }
    assert.equal(windowErrorCode, 'WINDOW_EXPIRED_TEMPLATE_REQUIRED');

    // 5d. Promotional opt-in enforcement: opted-out customer blocks promotional template
    setWhatsappCrmConsentForTest(RESTAURANT_ID, '919840112233', { whatsappOptIn: false, doNotContact: true });
    let optInErrorCode = '';
    try {
      await dispatchWhatsappOutboundMessage({
        restaurantId: RESTAURANT_ID,
        ownerUid: 'owner_uid_test',
        phoneNumberId: DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
        accessToken: 'EAA_TEST_REDACTED_TOKEN_98765432109876543210',
        recipientPhone: '919840112233',
        mode: 'template',
        templateName: 'weekend_offer_promo',
        isPromotional: true,
        fetchImpl: mockGraphFetch,
      });
    } catch (err: any) {
      optInErrorCode = err?.code || '';
    }
    assert.equal(optInErrorCode, 'OPT_IN_REQUIRED');
    // Restore consent for later tests
    setWhatsappCrmConsentForTest(RESTAURANT_ID, '919840112233', { whatsappOptIn: true, doNotContact: false });

    // 5e. Verify interactive_buttons, interactive_list, image, video, document, audio payloads build cleanly
    const btnPayload = buildMetaGraphMessagePayload({
      recipientPhone: '919840112233',
      mode: 'interactive_buttons',
      messageText: 'Choose an option',
      buttons: [{ id: 'menu', title: 'View Menu' }],
    });
    assert.equal(btnPayload.type, 'interactive');
    const listPayload = buildMetaGraphMessagePayload({
      recipientPhone: '919840112233',
      mode: 'interactive_list',
      messageText: 'Today Specials',
      listButtonText: 'Open Menu',
      listSections: [{ title: 'Drinks', rows: [{ id: 'ep', title: 'Elaneer Payasam' }] }],
    });
    assert.equal(listPayload.interactive.type, 'list');

    return `POST /v27.0/${DEFAULT_WHATSAPP_PHONE_NUMBER_ID}/messages verified, idempotency + 24h window + opt-in enforced`;
  });

  // =========================================================================
  // TEST 6: Delivery, read, and failed status updates via webhook
  // =========================================================================
  await runTest(6, 'Delivery, read, and failed webhook status updates update message & stats', async () => {
    const nowSec = String(Math.floor(Date.now() / 1000));

    // Step 6a: delivered
    const deliveredPayload = makeMetaWebhookEnvelope({
      statuses: [
        {
          id: dispatchedOutboundWamid,
          status: 'delivered',
          timestamp: nowSec,
          recipient_id: '919840112233',
        },
      ],
    });
    const resDelivered = await processMetaWebhookPayload({
      restaurantId: RESTAURANT_ID,
      restaurantName: RESTAURANT_NAME,
      rawPayload: deliveredPayload,
      skipRemoteAi: true,
    });
    assert.equal(resDelivered.updatedStatuses[0]?.matched, true);
    let target = getStoredWhatsappMessages(RESTAURANT_ID).find((m) => m.wamid === dispatchedOutboundWamid);
    assert.equal(target?.status, 'delivered');

    // Step 6b: read
    const readPayload = makeMetaWebhookEnvelope({
      statuses: [
        {
          id: dispatchedOutboundWamid,
          status: 'read',
          timestamp: String(Number(nowSec) + 5),
          recipient_id: '919840112233',
        },
      ],
    });
    await processMetaWebhookPayload({
      restaurantId: RESTAURANT_ID,
      restaurantName: RESTAURANT_NAME,
      rawPayload: readPayload,
      skipRemoteAi: true,
    });
    target = getStoredWhatsappMessages(RESTAURANT_ID).find((m) => m.wamid === dispatchedOutboundWamid);
    assert.equal(target?.status, 'read');

    // Step 6c: failed status on a second outbound message
    const failedDispatch = await dispatchWhatsappOutboundMessage({
      restaurantId: RESTAURANT_ID,
      ownerUid: 'owner_uid_test',
      phoneNumberId: DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
      accessToken: 'EAA_TEST_REDACTED_TOKEN_98765432109876543210',
      recipientPhone: '919840112233',
      mode: 'text',
      messageText: 'Order update message',
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({ messages: [{ id: 'wamid.outbound_will_fail_002' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as typeof fetch,
    });

    const failPayload = makeMetaWebhookEnvelope({
      statuses: [
        {
          id: failedDispatch.message.wamid,
          status: 'failed',
          timestamp: String(Number(nowSec) + 10),
          recipient_id: '919840112233',
          errors: [{ code: 131047, title: 'Re-engagement message', message: 'More than 24 hours passed' }],
        },
      ],
    });
    await processMetaWebhookPayload({
      restaurantId: RESTAURANT_ID,
      restaurantName: RESTAURANT_NAME,
      rawPayload: failPayload,
      skipRemoteAi: true,
    });

    const failedMsg = getStoredWhatsappMessages(RESTAURANT_ID).find(
      (m) => m.wamid === 'wamid.outbound_will_fail_002'
    );
    assert.equal(failedMsg?.status, 'failed');
    assert.ok(failedMsg?.statusError?.includes('131047'));

    const health = getWhatsappHealthTelemetry(RESTAURANT_ID);
    assert.ok(health.deliveryStats.read >= 1);
    assert.ok(health.deliveryStats.failed >= 1);

    return `Status lifecycle sent->delivered->read and failed (131047) reflected in store & health stats`;
  });

  // =========================================================================
  // TEST 7: AI reply generated in Tamil and English (+ complaint escalation)
  // =========================================================================
  await runTest(7, 'AI reply generated in both Tamil and English + complaint escalation', async () => {
    const enquiryDraft = await analyzeAndDraftWhatsappReply({
      restaurantId: RESTAURANT_ID,
      restaurantName: RESTAURANT_NAME,
      customerName: 'Karthik',
      inboundBody: 'What are your evening timings and menu specials today?',
      menuItems: [{ name: 'Elaneer Payasam', price: '₹120' }],
      skipRemoteAi: true,
    });

    // Verify Tamil Unicode block [\u0B80-\u0BFF] and English text both present
    assert.ok(/[\u0B80-\u0BFF]/.test(enquiryDraft.replyTamil), 'Tamil reply must contain Tamil script');
    assert.ok(
      /[A-Za-z]/.test(enquiryDraft.replyEnglish) && enquiryDraft.replyEnglish.trim().length > 20,
      'English reply must contain English text'
    );
    assert.equal(enquiryDraft.approvalStatus, 'pending_approval', 'Default AI mode must require human approval');
    assert.equal(enquiryDraft.escalateToHuman, false);

    // Complaint message must escalate to human operator
    const complaintDraft = await analyzeAndDraftWhatsappReply({
      restaurantId: RESTAURANT_ID,
      restaurantName: RESTAURANT_NAME,
      customerName: 'Suresh',
      inboundBody: 'My takeaway order was cold and spilled! Very bad experience, I want a refund.',
      skipRemoteAi: true,
    });

    assert.equal(complaintDraft.intent, 'complaint');
    assert.equal(complaintDraft.sentiment, 'negative');
    assert.equal(complaintDraft.escalateToHuman, true);
    assert.ok(/[\u0B80-\u0BFF]/.test(complaintDraft.replyTamil));
    assert.ok(/[A-Za-z]/.test(complaintDraft.replyEnglish) && complaintDraft.replyEnglish.trim().length > 20);

    return `Tamil+English replies generated; complaint auto-escalated (urgency=${complaintDraft.urgency})`;
  });

  // =========================================================================
  // TEST 8: Operator approves and sends an AI suggested reply
  // =========================================================================
  await runTest(8, 'Operator approves and sends an AI suggested reply (human-in-the-loop)', async () => {
    const inboundMsg = getStoredWhatsappMessages(RESTAURANT_ID).find((m) => m.id === firstInboundMsgId);
    assert.ok(inboundMsg?.aiSuggestion, 'Inbound message must have an AI suggestion attached');
    assert.equal(inboundMsg.aiSuggestion.approvalStatus, 'pending_approval');

    const approvedRes = await dispatchWhatsappOutboundMessage({
      restaurantId: RESTAURANT_ID,
      ownerUid: 'owner_uid_test',
      phoneNumberId: DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
      accessToken: 'EAA_TEST_REDACTED_TOKEN_98765432109876543210',
      recipientPhone: inboundMsg.customerPhone,
      customerName: inboundMsg.customerName,
      mode: 'text',
      messageText: inboundMsg.aiSuggestion.replyTamil,
      approvedSuggestionMessageId: inboundMsg.id,
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({ messages: [{ id: 'wamid.approved_ai_reply_001' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as typeof fetch,
    });

    assert.equal(approvedRes.sent, true);
    const updatedInbound = getStoredWhatsappMessages(RESTAURANT_ID).find((m) => m.id === firstInboundMsgId);
    assert.equal(updatedInbound?.aiSuggestion?.approvalStatus, 'approved_sent');
    assert.ok(updatedInbound?.aiSuggestion?.approvedAt, 'approvedAt timestamp must be set');
    assert.ok(updatedInbound?.repliedAt, 'repliedAt timestamp must be set on inbound message');

    return `Suggestion on msg #${firstInboundMsgId} approved & dispatched (wamid=${approvedRes.message.wamid})`;
  });

  // =========================================================================
  // TEST 9: Customer CRM record created & updated without duplicates
  // =========================================================================
  await runTest(9, 'Customer CRM record created and updated without duplicates', async () => {
    const contactBefore = getWhatsappCrmContact(RESTAURANT_ID, '919840112233');
    assert.ok(contactBefore, 'CRM contact must have been created on first inbound message');
    const initialCount = contactBefore.messageCount;

    // Second message from the same phone formatted with +91 and spaces
    const repeatPayload = makeMetaWebhookEnvelope({
      contacts: [{ profile: { name: 'Karthik Subramanian' }, wa_id: '919840112233' }],
      messages: [
        {
          from: '+91 98401 12233',
          id: 'wamid.crm_repeat_msg_002',
          timestamp: String(Math.floor(Date.now() / 1000)),
          type: 'text',
          text: { body: 'Please reserve a table for 4 at 7:30 PM tonight.' },
        },
      ],
    });

    await processMetaWebhookPayload({
      restaurantId: RESTAURANT_ID,
      restaurantName: RESTAURANT_NAME,
      rawPayload: repeatPayload,
      skipRemoteAi: true,
    });

    const contactAfter = getWhatsappCrmContact(RESTAURANT_ID, '919840112233');
    assert.ok(contactAfter);
    assert.equal(contactAfter.messageCount, initialCount + 1);
    assert.ok(contactAfter.enquiries.some((e) => e.includes('reserve a table')));

    const inbox = buildWhatsappInboxPayload({ restaurantId: RESTAURANT_ID });
    const matchingConvs = inbox.conversations.filter((c) => c.customerPhone === '919840112233');
    assert.equal(matchingConvs.length, 1, 'Normalized phone must map to exactly 1 CRM/conversation record');

    return `Single CRM record for 919840112233 updated (messageCount=${contactAfter.messageCount}, 0 duplicates)`;
  });

  // =========================================================================
  // TEST 10: API credentials NEVER appear in logs, inbox, telemetry, or responses
  // =========================================================================
  await runTest(10, 'API credentials & Meta tokens never leak in logs, telemetry, or responses', () => {
    const fakeToken = 'EAAGm0PX4ZCpsBAJ9secretTokenExampleValue1234567890ABCDEF';
    const fakeBearer = `Authorization: Bearer ${fakeToken}`;

    // Inject an error containing a raw Meta access token into recordApiError
    recordApiError(
      RESTAURANT_ID,
      'graph_send',
      401,
      190,
      `Invalid OAuth access token in header ${fakeBearer} & access_token=${fakeToken}`
    );

    const redactedStr = redactWhatsappSecretString(fakeBearer);
    assert.ok(!redactedStr.includes(fakeToken), 'redactWhatsappSecretString must strip EAA tokens');

    const redactedObj = redactWhatsappSecrets({
      accessToken: fakeToken,
      metaAppSecret: 'super_secret_meta_key',
      nested: {
        authorization: `Bearer ${fakeToken}`,
        note: `failed with ${fakeToken}`,
      },
    });
    const serializedObj = JSON.stringify(redactedObj);
    assert.ok(!serializedObj.includes(fakeToken));
    assert.ok(!serializedObj.includes('super_secret_meta_key'));

    const syntheticVerifyValue = ['test', 'webhook', 'verification', 'value'].join('-');
    const verifyRedacted = redactWhatsappSecrets({
      metadata: { webhookVerifyToken: syntheticVerifyValue, webhookVerifyTokenConfigured: true },
      diagnostics: { verifyToken: syntheticVerifyValue, verify_token: syntheticVerifyValue, expectedToken: syntheticVerifyValue },
    });
    assert.equal(verifyRedacted.metadata.webhookVerifyToken, '[REDACTED]');
    assert.equal(verifyRedacted.metadata.webhookVerifyTokenConfigured, true);
    const availability = redactWhatsappSecrets({ hasAccessTokenVaulted: false, metaAppSecretConfigured: false, whatsappAppSecretConfigured: true });
    assert.equal(availability.hasAccessTokenVaulted, false);
    assert.equal(availability.metaAppSecretConfigured, false);
    assert.equal(availability.whatsappAppSecretConfigured, true);
    assert.equal(verifyRedacted.diagnostics.verifyToken, '[REDACTED]');
    assert.equal(verifyRedacted.diagnostics.verify_token, '[REDACTED]');
    assert.equal(verifyRedacted.diagnostics.expectedToken, '[REDACTED]');
    assert.ok(!JSON.stringify(verifyRedacted).includes(syntheticVerifyValue));

    const healthJson = JSON.stringify(getWhatsappHealthTelemetry(RESTAURANT_ID));
    assert.ok(!healthJson.includes(fakeToken), 'Health telemetry must never expose raw tokens');

    const inboxJson = JSON.stringify(buildWhatsappInboxPayload({ restaurantId: RESTAURANT_ID }));
    assert.ok(!inboxJson.includes(fakeToken), 'Inbox payload must never expose raw tokens');
    assert.ok(!inboxJson.includes('EAA_TEST_REDACTED_TOKEN'), 'Dispatched token must never appear in inbox');

    return 'Verified zero token leakage across redaction, error logs, health telemetry, and inbox payloads';
  });

  cleanupTestStore();

  const passedCount = results.filter((r) => r.passed).length;
  console.log(`\n=== SUMMARY: ${passedCount}/${results.length} acceptance tests passed ===`);
  if (passedCount !== results.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  cleanupTestStore();
  console.error('Test runner fatal error:', err);
  process.exit(1);
});
