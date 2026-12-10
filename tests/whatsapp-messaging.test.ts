import 'dotenv/config';
import assert from 'assert';
import { selectPbosCloudChanges } from '../src/services/whatsapp-cloud-webhook.ts';
import fs from 'fs';
import { runFirestoreRulesAuditTests } from '../firestore.rules.test.ts';
import {
  buildMetaGraphMessagePayload,
  buildWhatsappAutoReplyAnalytics,
  buildWhatsappAutoReplyRecord,
  buildWhatsappMessageRecord,
  classifyWhatsappInquiryTopic,
  DEFAULT_WHATSAPP_AUTO_REPLY_PRESETS,
  DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
  drainPendingWebhookMessages,
  enqueuePendingWebhookMessages,
  isAutoReplyOnCooldown,
  markAutoReplyDispatched,
  matchWhatsappAutoReply,
  parseMetaWebhookMessages,
  registerRuntimeWhatsappWebhookConfig,
  registerRuntimeWhatsappOwnerSession,
  resolveRuntimeWhatsappOwnerSession,
  validateE164Digits,
  verifyWebhookChallenge,
} from '../src/lib/whatsapp.ts';

interface TestResult {
  name: string;
  passed: boolean;
  detail: string;
}

async function runWhatsAppTests() {
  const results: TestResult[] = [];
  const record = async (name: string, fn: () => Promise<string> | string) => {
    try {
      const detail = await fn();
      results.push({ name, passed: true, detail });
    } catch (err: any) {
      results.push({ name, passed: false, detail: err?.message || String(err) });
    }
  };

  await record('PBOS Cloud filters foreign and unidentified delivery changes', () => {
    const pbos = '123456789012345';
    const pos = '223456789012345';
    const change = (phone: string) => ({ value: { metadata: { phone_number_id: phone }, statuses: [{ id: 'synthetic-delivery' }] } });
    const allowed = change(pbos);
    const payload = { entry: [{ changes: [change(pos), allowed, change('')] }, { changes: [change(pos)] }] };
    assert.deepEqual(selectPbosCloudChanges(payload, pbos), [{ changes: [allowed] }]);
    assert.deepEqual(selectPbosCloudChanges(payload, ''), []);
    return 'Mixed delivery batches retain only explicitly configured PBOS phone changes';
  });

  // 1. Webhook challenge verification (retired default, custom runtime, and invalid token)
  await record('Webhook Challenge Verification (GET /api/v1/webhooks/whatsapp)', () => {
    const retiredDefault = verifyWebhookChallenge({
      mode: 'subscribe',
      verifyToken: 'localboost_wa_verify',
      challenge: 'challenge_xyz_99',
    });
    assert.strictEqual(retiredDefault.ok, false);
    assert.strictEqual(retiredDefault.status, 403);

    const invalid = verifyWebhookChallenge({
      mode: 'subscribe',
      verifyToken: 'wrong_verify_token',
      challenge: 'challenge_xyz_99',
    });
    assert.strictEqual(invalid.ok, false);
    assert.strictEqual(invalid.status, 403);

    registerRuntimeWhatsappWebhookConfig({
      restaurantId: 901,
      webhookVerifyToken: 'custom_paanagam_hook_2026',
      phoneNumberId: '555000111222',
    });
    const runtimeValid = verifyWebhookChallenge({
      mode: 'subscribe',
      verifyToken: 'custom_paanagam_hook_2026',
      challenge: 'runtime_ok',
    });
    assert.strictEqual(runtimeValid.ok, true);
    assert.strictEqual(runtimeValid.status, 200);

    return 'Verified default, rejected invalid (403), and accepted runtime-configured webhook token';
  });

  await record('Owner sessions require matching restaurant and phone identity', () => {
    const restaurantId = 98001;
    const phoneNumberId = 'fixture-phone-a';
    const owner = { restaurantId, uid: 'fixture-owner', token: 'fixture-session' };
    registerRuntimeWhatsappOwnerSession({ ...owner, phoneNumberId });
    assert.equal(resolveRuntimeWhatsappOwnerSession({ phoneNumberId })?.restaurantId, restaurantId);
    assert.equal(resolveRuntimeWhatsappOwnerSession({ explicitRestaurantId: restaurantId, phoneNumberId: 'fixture-phone-b' }), null);
    assert.equal(resolveRuntimeWhatsappOwnerSession({ explicitRestaurantId: restaurantId + 1, phoneNumberId }), null);
    assert.equal(resolveRuntimeWhatsappOwnerSession({}), null);
    registerRuntimeWhatsappOwnerSession({ ...owner, phoneNumberId: 'fixture-phone-b' });
    assert.equal(resolveRuntimeWhatsappOwnerSession({ phoneNumberId }), null);
    return 'Verified matching owner, conflicting identifiers, missing identifiers and replaced phone';
  });

  // 2. E.164 recipient digit validation
  await record('E.164 Recipient Phone Validation', () => {
    const ok = validateE164Digits('+91 78717-97171');
    assert.strictEqual(ok.valid, true);
    assert.strictEqual(ok.digits, '917871797171');

    const tooShort = validateE164Digits('12345');
    assert.strictEqual(tooShort.valid, false);
    assert(tooShort.error);

    const empty = validateE164Digits('');
    assert.strictEqual(empty.valid, false);

    return 'Verified E.164 sanitization (+91 78717-97171 -> 917871797171) and short/empty rejection';
  });

  // 3. Meta Webhook Payload Parser + Pending Webhook Queue Routing
  await record('Meta Webhook Inbound Parser & Tenant Queue Routing', () => {
    const webhookPayload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'WABA_TEST',
          changes: [
            {
              value: {
                messaging_product: 'whatsapp',
                metadata: { display_phone_number: '917871797171', phone_number_id: '555000111222' },
                contacts: [{ profile: { name: 'Karthik Kumar' }, wa_id: '919842212345' }],
                messages: [
                  {
                    from: '919842212345',
                    id: 'wamid.test_in_1',
                    type: 'text',
                    text: { body: 'Vanakkam! Can I book a table for 4?' },
                  },
                  {
                    from: '919443355667',
                    id: 'wamid.test_in_2',
                    type: 'interactive',
                    interactive: { button_reply: { id: 'btn_menu', title: 'View Today Specials' } },
                  },
                ],
              },
              field: 'messages',
            },
          ],
        },
      ],
    };

    const parsed = parseMetaWebhookMessages(webhookPayload);
    assert.strictEqual(parsed.length, 2);
    assert.strictEqual(parsed[0].customerPhone, '919842212345');
    assert.strictEqual(parsed[0].customerName, 'Karthik Kumar');
    assert.strictEqual(parsed[0].body, 'Vanakkam! Can I book a table for 4?');
    assert.strictEqual(parsed[1].messageType, 'interactive');
    assert.strictEqual(parsed[1].body, 'View Today Specials');

    const queuedCount = enqueuePendingWebhookMessages(parsed);
    assert.strictEqual(queuedCount, 2);

    // Other restaurant should NOT drain messages belonging to phone_number_id 555000111222 (restaurant 901)
    const wrongTenantDrain = drainPendingWebhookMessages({ restaurantId: 902, phoneNumberId: '999888777' });
    assert.strictEqual(wrongTenantDrain.length, 0);

    const rightTenantDrain = drainPendingWebhookMessages({ restaurantId: 901, phoneNumberId: '555000111222' });
    assert.strictEqual(rightTenantDrain.length, 2);

    // Queue should now be empty
    const secondDrain = drainPendingWebhookMessages({ restaurantId: 901, phoneNumberId: '555000111222' });
    assert.strictEqual(secondDrain.length, 0);

    // Verify Phone Number ID 779454168588200 text + media (image & document) parsing
    assert.strictEqual(DEFAULT_WHATSAPP_PHONE_NUMBER_ID, '779454168588200');
    const mediaWebhookPayload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'WABA_PAANAGAM',
          changes: [
            {
              value: {
                messaging_product: 'whatsapp',
                metadata: {
                  display_phone_number: '917871797171',
                  phone_number_id: DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
                },
                contacts: [{ profile: { name: 'Meena S' }, wa_id: '919840011223' }],
                messages: [
                  {
                    from: '919840011223',
                    id: 'wamid.media_img_1',
                    type: 'image',
                    image: { id: 'img_123', caption: 'Catering menu photo inquiry' },
                  },
                  {
                    from: '919840011223',
                    id: 'wamid.media_doc_1',
                    type: 'document',
                    document: { id: 'doc_456', filename: 'EventGuestList.pdf', caption: '50 guests' },
                  },
                ],
              },
              field: 'messages',
            },
          ],
        },
      ],
    };

    const parsedMedia = parseMetaWebhookMessages(mediaWebhookPayload);
    assert.strictEqual(parsedMedia.length, 2);
    assert.strictEqual(parsedMedia[0].phoneNumberId, '779454168588200');
    assert.strictEqual(parsedMedia[0].messageType, 'image');
    assert.strictEqual(parsedMedia[0].body, 'Catering menu photo inquiry');
    assert.strictEqual(parsedMedia[1].messageType, 'document');
    assert.strictEqual(parsedMedia[1].body, '[Document: EventGuestList.pdf] 50 guests');

    enqueuePendingWebhookMessages(parsedMedia);
    assert.strictEqual(drainPendingWebhookMessages({restaurantId:1,phoneNumberId:DEFAULT_WHATSAPP_PHONE_NUMBER_ID}).length,0);
    registerRuntimeWhatsappWebhookConfig({restaurantId:1,phoneNumberId:DEFAULT_WHATSAPP_PHONE_NUMBER_ID});
    const drainedDefault = drainPendingWebhookMessages({
      restaurantId: 1,
      phoneNumberId: DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
    });
    assert.strictEqual(drainedDefault.length, 2);

    return 'Parsed Meta text/interactive/media payloads for 779454168588200 and verified tenant-isolated queue draining';
  });

  // 4. Schema-safe WhatsappMessage record builder & Graph API payload builder
  await record('Firestore Blueprint Schema Compliance & Graph API Payload Builder', () => {
    const longBody = 'A'.repeat(4500);
    const rec = buildWhatsappMessageRecord({
      id: 123456,
      restaurantId: 101,
      ownerUid: 'owner_uid_123',
      customerPhone: '+91 78717 97171',
      direction: 'outbound',
      messageType: 'text',
      body: longBody,
      wamid: 'wamid.sandbox_1',
      deliveryMode: 'inbox_sandbox',
      status: 'sandbox_queued',
    });

    assert.strictEqual(rec.ownerUid, 'owner_uid_123');
    assert.strictEqual(rec.customerPhone, '917871797171');
    assert.strictEqual(rec.body.length, 4000, 'Body must respect Firestore maxLength 4000');
    assert.strictEqual(rec.status, 'sandbox_queued');
    assert.strictEqual(rec.deliveryMode, 'inbox_sandbox');

    const tplPayload = buildMetaGraphMessagePayload({
      recipientPhone: '917871797171',
      mode: 'template',
      templateName: 'hello_world',
      languageCode: 'en_US',
    });
    assert.strictEqual(tplPayload.type, 'template');
    assert.strictEqual(tplPayload.template?.name, 'hello_world');

    const textPayload = buildMetaGraphMessagePayload({
      recipientPhone: '917871797171',
      mode: 'text',
      messageText: 'Vanakkam! Table confirmed.',
    });
    assert.strictEqual(textPayload.type, 'text');
    assert.strictEqual(textPayload.text?.body, 'Vanakkam! Table confirmed.');

    return 'Verified WhatsappMessage record truncation/required fields and Meta Graph v21.0 text/template payloads';
  });

  // 5. Automated Inquiry Response Rule Matching, Priority, Tamil Keywords, Placeholders & Cooldown
  await record('WhatsApp Automated Inquiry Response Matching & Cooldown Engine', () => {
    const presetRules = DEFAULT_WHATSAPP_AUTO_REPLY_PRESETS.map((p, idx) =>
      buildWhatsappAutoReplyRecord({
        id: 500 + idx,
        restaurantId: 101,
        ownerUid: 'owner_uid_123',
        ...p,
        active: true,
      })
    );

    const exactRule = buildWhatsappAutoReplyRecord({
      id: 499,
      restaurantId: 101,
      ownerUid: 'owner_uid_123',
      title: 'Exact Hi Greeting',
      category: 'custom',
      matchType: 'exact',
      keywords: ['hi', 'vanakkam'],
      replyBody: 'Vanakkam {{customerName}}! Welcome to {{restaurantName}}. Reply "menu" or "table".',
      priority: 1,
      active: true,
      requireManualReview: false,
    });

    const containsAllRule = buildWhatsappAutoReplyRecord({
      id: 498,
      restaurantId: 101,
      ownerUid: 'owner_uid_123',
      title: 'Sunday Lunch Table',
      category: 'reservations',
      matchType: 'contains_all',
      keywords: ['sunday', 'lunch'],
      replyBody: 'Sunday Lunch tables at {{restaurantName}} open at 12:00 PM!',
      priority: 5,
      active: true,
      requireManualReview: false,
    });

    const fallbackRule = buildWhatsappAutoReplyRecord({
      id: 900,
      restaurantId: 101,
      ownerUid: 'owner_uid_123',
      title: 'Default Guest Fallback',
      category: 'support',
      matchType: 'fallback',
      keywords: [],
      replyBody: 'Thanks {{customerName}}! A host at {{restaurantName}} will reply shortly.',
      priority: 999,
      active: true,
      requireManualReview: false,
    });

    const allRules = [...presetRules, exactRule, containsAllRule, fallbackRule];

    const exactHit = matchWhatsappAutoReply({
      inboundText: 'Vanakkam',
      customerName: 'Karthik',
      restaurantName: 'Paanagam',
      rules: allRules,
    });
    assert.strictEqual(exactHit.matched, true);
    assert.strictEqual(exactHit.rule?.id, 499);
    assert(exactHit.renderedReply?.includes('Karthik'));
    assert(exactHit.renderedReply?.includes('Paanagam'));

    const allHit = matchWhatsappAutoReply({
      inboundText: 'Do you serve lunch on Sunday?',
      customerName: 'Priya',
      restaurantName: 'Paanagam',
      rules: allRules,
    });
    assert.strictEqual(allHit.matched, true);
    assert.strictEqual(allHit.rule?.id, 498);

    const tamilHit = matchWhatsappAutoReply({
      inboundText: 'இன்று மெனு என்ன?',
      customerName: 'Senthil',
      restaurantName: 'Paanagam',
      rules: allRules,
    });
    assert.strictEqual(tamilHit.matched, true);
    assert.strictEqual(tamilHit.rule?.category, 'menu_specials');

    const fallbackHit = matchWhatsappAutoReply({
      inboundText: 'Random unmatched question about parking',
      customerName: 'Arun',
      restaurantName: 'Paanagam',
      rules: allRules,
      allowFallback: true,
    });
    assert.strictEqual(fallbackHit.matched, true);
    assert.strictEqual(fallbackHit.rule?.id, 900);

    const noFallbackHit = matchWhatsappAutoReply({
      inboundText: 'Random unmatched question about parking',
      customerName: 'Arun',
      restaurantName: 'Paanagam',
      rules: allRules,
      allowFallback: false,
    });
    assert.strictEqual(noFallbackHit.matched, false);

    // Cooldown verification
    const t0 = 1_700_000_000_000;
    assert.strictEqual(
      isAutoReplyOnCooldown({ restaurantId: 101, customerPhone: '917871797171', ruleId: 500, cooldownMinutes: 15, nowMs: t0 }),
      false
    );
    markAutoReplyDispatched({ restaurantId: 101, customerPhone: '917871797171', ruleId: 500, nowMs: t0 });
    assert.strictEqual(
      isAutoReplyOnCooldown({ restaurantId: 101, customerPhone: '917871797171', ruleId: 500, cooldownMinutes: 15, nowMs: t0 + 5 * 60_000 }),
      true
    );
    assert.strictEqual(
      isAutoReplyOnCooldown({ restaurantId: 101, customerPhone: '917871797171', ruleId: 500, cooldownMinutes: 15, nowMs: t0 + 16 * 60_000 }),
      false
    );

    return 'Verified exact/contains_all/keywords/Tamil/fallback matching, placeholder rendering & cooldown governance';
  });

  // 5b. Auto-Reply Analytics aggregation: triggers per rule, topics, daily volume, and top 5 recent triggers
  await record('WhatsApp Auto-Reply Analytics & Topic Classification Aggregation', () => {
    const nowMs = Date.UTC(2026, 10, 18, 12, 0, 0);
    const rules = [
      {
        ...buildWhatsappAutoReplyRecord({
          id: 10,
          restaurantId: 101,
          ownerUid: 'owner_uid_123',
          title: 'Table Reservation Helper',
          category: 'reservations',
          matchType: 'keywords',
          keywords: ['table', 'book'],
          replyBody: 'Sure!',
          priority: 1,
          active: true,
        }),
        triggerCount: 4,
        lastTriggeredAt: new Date(nowMs - 3600_000).toISOString(),
      },
      {
        ...buildWhatsappAutoReplyRecord({
          id: 11,
          restaurantId: 101,
          ownerUid: 'owner_uid_123',
          title: 'Daily Menu & Specials',
          category: 'menu_specials',
          matchType: 'keywords',
          keywords: ['menu', 'biryani'],
          replyBody: 'Today specials!',
          priority: 2,
          active: true,
        }),
        triggerCount: 2,
        lastTriggeredAt: new Date(nowMs - 86_400_000).toISOString(),
      },
    ];

    const topic1 = classifyWhatsappInquiryTopic('Can I book a table for dinner?', rules);
    assert.strictEqual(topic1.category, 'reservations');
    const topic2 = classifyWhatsappInquiryTopic('What time do you close tonight?', rules);
    assert.strictEqual(topic2.category, 'hours_location');

    const inboundMessages = [
      buildWhatsappMessageRecord({
        id: 1,
        restaurantId: 101,
        ownerUid: 'owner_uid_123',
        customerPhone: '919842211111',
        customerName: 'Arun',
        direction: 'inbound',
        deliveryMode: 'inbox_sandbox',
        status: 'received',
        body: 'Can I book a table for 4?',
        createdAt: new Date(nowMs - 3600_000).toISOString(),
      }),
      buildWhatsappMessageRecord({
        id: 2,
        restaurantId: 101,
        ownerUid: 'owner_uid_123',
        customerPhone: '919842222222',
        customerName: 'Divya',
        direction: 'inbound',
        deliveryMode: 'inbox_sandbox',
        status: 'received',
        body: 'Do you have biryani on the menu today?',
        createdAt: new Date(nowMs - 86_400_000).toISOString(),
      }),
      buildWhatsappMessageRecord({
        id: 3,
        restaurantId: 101,
        ownerUid: 'owner_uid_123',
        customerPhone: '919842233333',
        customerName: 'Automated Probe',
        direction: 'inbound',
        deliveryMode: 'inbox_sandbox',
        status: 'received',
        wamid: 'wamid.probe_999',
        body: 'Probe should be filtered',
        createdAt: new Date(nowMs).toISOString(),
      }),
    ];

    const triggerAuditLogs = Array.from({ length: 6 }, (_, i) => ({
      id: 100 + i,
      entityId: String(i % 2 === 0 ? 10 : 11),
      metadata: {
        ruleId: i % 2 === 0 ? 10 : 11,
        ruleTitle: i % 2 === 0 ? 'Table Reservation Helper' : 'Daily Menu & Specials',
        category: i % 2 === 0 ? 'reservations' : 'menu_specials',
        customerPhone: `91984220000${i}`,
        customerName: `Guest ${i}`,
        deliveryMode: 'inbox_sandbox',
      },
      createdAt: new Date(nowMs - (5 - i) * 600_000).toISOString(),
    }));

    const analytics = buildWhatsappAutoReplyAnalytics({
      restaurantId: 101,
      engineEnabled: true,
      rules,
      messages: inboundMessages,
      triggerAuditLogs,
      days: 14,
      nowMs,
    });

    assert.strictEqual(analytics.triggersPerRule[0].ruleId, 10);
    assert.strictEqual(analytics.triggersPerRule[0].triggerCount, 4);
    assert.strictEqual(analytics.dailyVolume.length, 14);
    assert.strictEqual(analytics.recentTriggers.length, 5, 'Should return at most 5 recent triggers');
    assert.strictEqual(analytics.recentTriggers[0].customerPhone, '919842200005', 'Recent triggers must be sorted newest-first');
    assert.strictEqual(analytics.inboundMessagesCount, 2, 'Automated Probe messages must be excluded');
    assert(analytics.commonTopics.some((t) => t.category === 'reservations' && t.inboundCount === 1 && t.triggeredCount === 4));

    return 'Verified triggersPerRule, commonTopics, 14-day dailyVolume, probe exclusion & top-5 newest-first recentTriggers';
  });

  // 6. Firestore rules + blueprint audit
  await record('Firestore Rules & Blueprint Coverage for whatsappMessages & whatsappAutoReplies', () => {
    const audit = runFirestoreRulesAuditTests();
    assert.strictEqual(audit.dirtyDozenBlocked, true);
    const rules = fs.readFileSync('./firestore.rules', 'utf8');
    assert(rules.includes('function isValidWhatsappMessage(data)'));
    assert(rules.includes('match /whatsappMessages/{docId}'));
    assert(rules.includes('function isValidWhatsappAutoReply(data)'));
    assert(rules.includes('match /whatsappAutoReplies/{docId}'));
    assert(rules.includes('sandbox_queued'));
    return `Verified whatsappMessages & whatsappAutoReplies hardened rules + blueprint (${audit.passed} invariants passed)`;
  });

  // 7. Live Server HTTP Probes (Webhook Challenge, Webhook POST, and Protected Auth Gates)
  await record('Live Server HTTP WhatsApp Webhook & Auth Enforcement Probes', async () => {
    const baseUrl = 'http://localhost:3000';
    const expectedVerify = (process.env.WHATSAPP_VERIFY_TOKEN || process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '').trim();

    for (const webhookPath of ['/whatsapp/webhook', '/api/v1/webhooks/whatsapp']) {
      const challengeRes = await fetch(
        `${baseUrl}${webhookPath}?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(expectedVerify)}&hub.challenge=live_probe_777`
      );
      assert.strictEqual(
        challengeRes.status,
        expectedVerify ? 200 : 403,
        `Unexpected webhook challenge status on ${webhookPath}`
      );
      const challengeBody = await challengeRes.text();
      if (expectedVerify) assert.strictEqual(challengeBody, 'live_probe_777');

      const badChallengeRes = await fetch(
        `${baseUrl}${webhookPath}?hub.mode=subscribe&hub.verify_token=bad_token_zzz&hub.challenge=live_probe_777`
      );
      assert.strictEqual(
        badChallengeRes.status,
        403,
        `Expected 403 for wrong webhook verify token on ${webhookPath}, got ${badChallengeRes.status}`
      );

      const hookPostRes = await fetch(`${baseUrl}${webhookPath}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          object: 'whatsapp_business_account',
          entry: [
            {
              id: 'waba_live_probe',
              changes: [
                {
                  value: {
                    messaging_product: 'whatsapp',
                    metadata: {
                      display_phone_number: '15550009999',
                      phone_number_id: 'automated_probe_sandbox_test',
                    },
                    contacts: [{ profile: { name: 'Automated Probe' }, wa_id: '917871797171' }],
                    messages: [
                      {
                        from: '917871797171',
                        id: `wamid.probe_${Date.now()}`,
                        text: { body: 'Webhook automated test message' },
                        type: 'text',
                      },
                    ],
                  },
                  field: 'messages',
                },
              ],
            },
          ],
        }),
      });
      assert.strictEqual(hookPostRes.status, 503);
      assert.deepEqual(await hookPostRes.json(), { error: 'PBOS phone binding unavailable.' });
    }

    const protectedRoutes = [
      { method: 'GET', path: '/api/v1/restaurants/1/whatsapp/messages' },
      { method: 'GET', path: '/api/v1/restaurants/1/whatsapp/diagnostics' },
      { method: 'POST', path: '/api/v1/restaurants/1/whatsapp/configure' },
      { method: 'POST', path: '/api/v1/restaurants/1/whatsapp/send' },
      { method: 'POST', path: '/api/v1/restaurants/1/whatsapp/test-send' },
      { method: 'POST', path: '/api/v1/restaurants/1/whatsapp/simulate-inbound' },
      { method: 'GET', path: '/api/v1/restaurants/1/whatsapp/auto-replies' },
      { method: 'GET', path: '/api/v1/restaurants/1/whatsapp/auto-replies/analytics' },
      { method: 'PUT', path: '/api/v1/restaurants/1/whatsapp/auto-replies/settings' },
      { method: 'POST', path: '/api/v1/restaurants/1/whatsapp/auto-replies/seed-presets' },
      { method: 'POST', path: '/api/v1/restaurants/1/whatsapp/auto-replies/test-match' },
      { method: 'POST', path: '/api/v1/restaurants/1/whatsapp/auto-replies' },
      { method: 'PUT', path: '/api/v1/restaurants/1/whatsapp/auto-replies/1' },
      { method: 'DELETE', path: '/api/v1/restaurants/1/whatsapp/auto-replies/1' },
    ];
    for (const r of protectedRoutes) {
      const res = await fetch(`${baseUrl}${r.path}`, {
        method: r.method,
        headers: { 'Content-Type': 'application/json' },
        ...(r.method !== 'GET' ? { body: JSON.stringify({}) } : {}),
      });
      assert.strictEqual(res.status, 401, `Expected 401 on unauthenticated ${r.method} ${r.path}, got ${res.status}`);
    }

    return `Verified GET webhook 200/403 challenge, unbound-phone POST refusal, and 401 auth locks across all ${protectedRoutes.length} protected WhatsApp endpoints`;
  });

  const failed = results.filter((r) => !r.passed);
  console.log('\n=== WHATSAPP MESSAGING VERIFICATION REPORT ===');
  for (const r of results) {
    console.log(`[${r.passed ? 'PASS' : 'FAIL'}] ${r.name} -> ${r.detail}`);
  }
  console.log(`=== SUMMARY: ${results.length - failed.length}/${results.length} PASSED ===\n`);

  if (failed.length > 0) {
    process.exit(1);
  }
}

runWhatsAppTests();
