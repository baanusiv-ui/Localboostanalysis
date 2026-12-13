import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  NAMAKKAL_MARKET_META_CONFIG,
  OBSOLETE_WHATSAPP_ASSET_IDS,
  PAANAGAM_WHATSAPP_CONFIG,
  PERMANENT_META_LEGAL_URLS,
  assertNotObsoleteWhatsappAsset,
  discoverMetaAdAccounts,
  isCrossAppSecretReuse,
  isPbosSharedWhatsappSenderReady,
  isObsoleteWhatsappAssetId,
  resolveNamakkalMetaAppId,
  resolveNamakkalMetaBusinessId,
  resolveNamakkalMetaConfigId,
  resolveProductionUrls,
  resolveWhatsappAppSecret,
  resolveWhatsappBusinessPortfolioId,
  resolveWhatsappGraphApiVersion,
  resolveWhatsappMetaAppId,
  resolveWhatsappPhoneId,
  resolveWhatsappWabaId,
  verifyMetaSignedRequest,
  verifyWhatsappGraphApiVersionCompatibility,
} from '../src/config/metaWhatsappConfig.ts';
import {
  computeMetaWebhookSignature,
  verifyLocalboostWhatsappWebhookRequest,
  verifyMetaWebhookSignature,
} from '../src/lib/whatsapp.ts';
import {
  createInMemoryHandshakeNonceStore,
  signWebsiteCompatibleRequest,
} from '../src/lib/pos-handshake.ts';

test('Dual-app identity constants and zero cross-app ID overlap', () => {
  assert.equal(NAMAKKAL_MARKET_META_CONFIG.appId, '29188659877407279');
  assert.equal(NAMAKKAL_MARKET_META_CONFIG.configId, '1445505124333564');
  assert.equal(NAMAKKAL_MARKET_META_CONFIG.businessId, '5650861795028175');
  assert.equal(NAMAKKAL_MARKET_META_CONFIG.facebookPageId, '1317192611485832');
  assert.equal(NAMAKKAL_MARKET_META_CONFIG.instagramBusinessAccountId, '17841407419997469');

  assert.equal(PAANAGAM_WHATSAPP_CONFIG.metaAppId, '2778182889262054');
  assert.equal(PAANAGAM_WHATSAPP_CONFIG.businessPortfolioId, '1220162205109484');
  assert.equal(PAANAGAM_WHATSAPP_CONFIG.wabaId, '1153607770460877');
  assert.equal(PAANAGAM_WHATSAPP_CONFIG.phoneNumberId, '1538899789298059');
  assert.equal(PAANAGAM_WHATSAPP_CONFIG.displayNumber, '+91 94887 13616');
  assert.equal(PAANAGAM_WHATSAPP_CONFIG.defaultGraphApiVersion, 'v27.0');
  assert.equal(
    PAANAGAM_WHATSAPP_CONFIG.preservedWebsiteWebhookUrl,
    'https://96degree.co.in/api/webhooks/whatsapp'
  );
  assert.equal(
    PAANAGAM_WHATSAPP_CONFIG.posWebhookUrl,
    'https://paanagampos-1000670241728.asia-southeast1.run.app/api/webhooks/whatsapp'
  );

  // Strict non-overlap between App 1 and App 2
  assert.notEqual(resolveNamakkalMetaAppId({}), resolveWhatsappMetaAppId({}));
  assert.notEqual(resolveNamakkalMetaBusinessId({}), resolveWhatsappBusinessPortfolioId({}));
  assert.equal(resolveNamakkalMetaConfigId({}), '1445505124333564');
  assert.equal(resolveWhatsappGraphApiVersion({}), 'v27.0');
  assert.equal(PERMANENT_META_LEGAL_URLS.privacyPolicy, 'https://96degree.co.in/privacy-policy.html');
  assert.equal(
    PERMANENT_META_LEGAL_URLS.dataDeletionInstructions,
    'https://96degree.co.in/data-deletion.html'
  );
  assert.equal(
    PERMANENT_META_LEGAL_URLS.dataDeletionCallback,
    'https://96degree.co.in/api/meta/data-deletion'
  );
});

test('Cross-app secret isolation & fail-closed WhatsApp webhook HMAC verification', () => {
  const namakkalSecret = 'namakkal_market_app_secret_001';
  const whatsappSecret = 'paanagam_messaging_wa_secret_002';

  assert.equal(
    isCrossAppSecretReuse({
      META_APP_SECRET: namakkalSecret,
      WHATSAPP_META_APP_SECRET: namakkalSecret,
    }),
    true
  );
  assert.equal(
    isCrossAppSecretReuse({
      META_APP_SECRET: namakkalSecret,
      WHATSAPP_META_APP_SECRET: whatsappSecret,
    }),
    false
  );

  // resolveWhatsappAppSecret MUST NEVER fall back to META_APP_SECRET
  assert.equal(resolveWhatsappAppSecret({ META_APP_SECRET: namakkalSecret }), '');
  assert.equal(
    resolveWhatsappAppSecret({
      META_APP_SECRET: namakkalSecret,
      WHATSAPP_META_APP_SECRET: whatsappSecret,
    }),
    whatsappSecret
  );

  const rawBody = Buffer.from(
    JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ id: '1153607770460877', changes: [] }],
    }),
    'utf8'
  );

  // Signature created with Namakkal Market secret MUST FAIL against WhatsApp App secret
  const crossAppSig = computeMetaWebhookSignature(rawBody, namakkalSecret);
  const rejectedCrossApp = verifyMetaWebhookSignature({
    rawBody,
    signatureHeader: crossAppSig,
    appSecret: whatsappSecret,
    requireSecret: true,
  });
  assert.equal(rejectedCrossApp.valid, false);
  assert.equal(rejectedCrossApp.enforced, true);

  // Signature created with WHATSAPP_META_APP_SECRET succeeds
  const validWaSig = computeMetaWebhookSignature(rawBody, whatsappSecret);
  const acceptedWa = verifyMetaWebhookSignature({
    rawBody,
    signatureHeader: validWaSig,
    appSecret: whatsappSecret,
    requireSecret: true,
  });
  assert.equal(acceptedWa.valid, true);

  // Missing secret with requireSecret: true fails closed
  const failClosed = verifyMetaWebhookSignature({
    rawBody,
    signatureHeader: validWaSig,
    appSecret: '',
    requireSecret: true,
  });
  assert.equal(failClosed.valid, false);
  assert.equal(failClosed.enforced, true);
});

test('Obsolete asset IDs are blocked across resolvers and webhook requests', async () => {
  const blockedIds = [
    '1141437475556104',
    '1712639070205380',
    '102421852745880',
    '2120765425218505',
    '659350459843324',
    '779454168588200',
    '1353107624562971',
  ];

  for (const obsoleteId of blockedIds) {
    assert.equal(OBSOLETE_WHATSAPP_ASSET_IDS.has(obsoleteId), true);
    assert.equal(isObsoleteWhatsappAssetId(obsoleteId), true);
    assert.throws(() => assertNotObsoleteWhatsappAsset(obsoleteId, 'Test Asset'));

    // Resolvers reject obsolete stored/env values and enforce approved defaults
    assert.equal(
      resolveWhatsappPhoneId(obsoleteId, { WHATSAPP_PHONE_NUMBER_ID: obsoleteId }),
      '1538899789298059'
    );
    assert.equal(
      resolveWhatsappWabaId(obsoleteId, { WHATSAPP_WABA_ID: obsoleteId }),
      '1153607770460877'
    );
    assert.equal(
      resolveWhatsappMetaAppId({ WHATSAPP_META_APP_ID: obsoleteId }),
      '2778182889262054'
    );
  }

  // Inbound webhook bearing an obsolete phone_number_id or WABA ID returns 403
  const obsoleteWebhookBody = {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '1141437475556104',
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: '102421852745880' },
              messages: [],
            },
          },
        ],
      },
    ],
  };
  const rejected = await verifyLocalboostWhatsappWebhookRequest({
    rawBody: JSON.stringify(obsoleteWebhookBody),
    body: obsoleteWebhookBody,
    headers: {},
    path: '/api/webhooks/whatsapp',
    requireStrictAuth: false,
  });
  assert.equal(rejected.valid, false);
  assert.equal(rejected.statusCode, 403);
});

test('verifyWhatsappGraphApiVersionCompatibility recognizes HTTP 200 and Meta OAuthException 2500 for v27.0', async () => {
  const okRes = await verifyWhatsappGraphApiVersionCompatibility({
    version: 'v27.0',
    fetchImpl: async () => new Response(JSON.stringify({ id: '123' }), { status: 200 }),
  });
  assert.equal(okRes.version, 'v27.0');
  assert.equal(okRes.compatible, true);

  const code2500Res = await verifyWhatsappGraphApiVersionCompatibility({
    version: 'v27.0',
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          error: {
            message: 'An active access token must be used to query information about the current user.',
            type: 'OAuthException',
            code: 2500,
          },
        }),
        { status: 400 }
      ),
  });
  assert.equal(code2500Res.compatible, true);

  const unsupportedRes = await verifyWhatsappGraphApiVersionCompatibility({
    version: 'v99.9',
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          error: {
            message: 'Unknown path components: /v99.9/me',
            type: 'OAuthException',
            code: 2500,
          },
        }),
        { status: 400 }
      ),
  });
  assert.equal(unsupportedRes.compatible, false);
});

test('discoverMetaAdAccounts checks /me/adaccounts and falls back to business/owned_ad_accounts', async () => {
  const seenUrls: string[] = [];
  const res = await discoverMetaAdAccounts({
    accessToken: 'meta_token_test',
    businessId: '5650861795028175',
    graphVersion: 'v21.0',
    fetchImpl: async (input) => {
      const url = String(input);
      seenUrls.push(url);
      if (url.includes('/me/adaccounts')) {
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
      }
      if (url.includes('/5650861795028175/owned_ad_accounts')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'act_8899001122',
                account_id: '8899001122',
                name: 'Namakkal Market Ads',
                account_status: 1,
                currency: 'INR',
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    },
  });

  assert.equal(seenUrls.length, 2);
  assert.equal(res.adAccounts.length, 1);
  assert.equal(res.primaryAdAccount?.id, 'act_8899001122');
  assert.equal(res.primaryAdAccount?.source, 'business_owned_ad_accounts');
  assert.equal(res.error, null);
});

test('Website -> Localboost webhook forwarding validates auth, blocks replay, validates Phone ID, and surfaces dedupe flags', async () => {
  const nonceStore = createInMemoryHandshakeNonceStore();
  const payload = {
    object: 'whatsapp_business_account',
    forwarding: {
      sourceApp: 'website',
      websiteAutoReplySent: true,
      receiptHandledByPos: true,
    },
    entry: [
      {
        id: '1153607770460877',
        changes: [
          {
            field: 'messages',
            value: {
              metadata: {
                display_phone_number: '919488713616',
                phone_number_id: '1538899789298059',
              },
              messages: [
                {
                  from: '919840011223',
                  id: 'wamid.fwd_1',
                  timestamp: '1763700000',
                  type: 'text',
                  text: { body: 'Send my bill PDF' },
                },
              ],
            },
          },
        ],
      },
    ],
  };

  const forwardHeaders = signWebsiteCompatibleRequest({
    originApp: 'website',
    method: 'POST',
    path: '/api/webhooks/whatsapp',
    body: payload,
  });

  const firstAttempt = await verifyLocalboostWhatsappWebhookRequest({
    rawBody: JSON.stringify(payload),
    body: payload,
    headers: forwardHeaders as unknown as Record<string, string>,
    path: '/api/webhooks/whatsapp',
    requireStrictAuth: true,
    nonceStore,
  });
  assert.equal(firstAttempt.valid, true);
  assert.equal(firstAttempt.authSource, 'website_forward');
  assert.equal(firstAttempt.forwardedByWebsite, true);
  assert.equal(firstAttempt.websiteAutoReplySent, true);
  assert.equal(firstAttempt.receiptHandledByPos, true);

  // Replay of exact same nonce must be rejected
  const replayAttempt = await verifyLocalboostWhatsappWebhookRequest({
    rawBody: JSON.stringify(payload),
    body: payload,
    headers: forwardHeaders as unknown as Record<string, string>,
    path: '/api/webhooks/whatsapp',
    requireStrictAuth: true,
    nonceStore,
  });
  assert.equal(replayAttempt.valid, false);
  assert.equal(replayAttempt.statusCode, 409);

  // Wrong tenant Phone ID (valid format, not 1538899789298059) must be rejected with 403
  const wrongTenantPayload = {
    ...payload,
    entry: [
      {
        id: '1153607770460877',
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: '999999999999999' },
              messages: [],
            },
          },
        ],
      },
    ],
  };
  const wrongTenantHeaders = signWebsiteCompatibleRequest({
    originApp: 'website',
    method: 'POST',
    path: '/api/webhooks/whatsapp',
    body: wrongTenantPayload,
  });
  const wrongTenantResult = await verifyLocalboostWhatsappWebhookRequest({
    rawBody: JSON.stringify(wrongTenantPayload),
    body: wrongTenantPayload,
    headers: wrongTenantHeaders as unknown as Record<string, string>,
    path: '/api/webhooks/whatsapp',
    requireStrictAuth: true,
    nonceStore,
  });
  assert.equal(wrongTenantResult.valid, false);
  assert.equal(wrongTenantResult.statusCode, 403);
});

test('verifyMetaSignedRequest verifies both Meta apps separately and resolveProductionUrls rejects ephemeral hosts', () => {
  const toB64Url = (buf: Buffer) =>
    buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');

  const buildSignedRequest = (payload: Record<string, unknown>, secret: string) => {
    const encodedPayload = toB64Url(Buffer.from(JSON.stringify(payload), 'utf8'));
    const sig = crypto.createHmac('sha256', secret).update(encodedPayload).digest();
    return `${toB64Url(sig)}.${encodedPayload}`;
  };

  const metaSecret = 'secret_namakkal_test_1';
  const waSecret = 'secret_whatsapp_test_2';

  const metaReq = buildSignedRequest({ user_id: 'fb_user_1' }, metaSecret);
  const waReq = buildSignedRequest({ user_id: 'wa_user_2' }, waSecret);

  const verifiedMeta = verifyMetaSignedRequest({
    signedRequest: metaReq,
    metaAppSecret: metaSecret,
    whatsappMetaAppSecret: waSecret,
  });
  assert.equal(verifiedMeta.valid, true);
  assert.equal(verifiedMeta.app, 'namakkal_market');
  assert.equal(verifiedMeta.payload?.user_id, 'fb_user_1');

  const verifiedWa = verifyMetaSignedRequest({
    signedRequest: waReq,
    metaAppSecret: metaSecret,
    whatsappMetaAppSecret: waSecret,
  });
  assert.equal(verifiedWa.valid, true);
  assert.equal(verifiedWa.app, 'paanagam_messaging');
  assert.equal(verifiedWa.payload?.user_id, 'wa_user_2');

  const invalidSig = verifyMetaSignedRequest({
    signedRequest: buildSignedRequest({ user_id: 'bad' }, 'wrong_secret'),
    metaAppSecret: metaSecret,
    whatsappMetaAppSecret: waSecret,
  });
  assert.equal(invalidSig.valid, false);

  const previewUrls = resolveProductionUrls({
    APP_URL: 'https://ais-dev-gcrimvoqaxc2hy6q52kzfw-628429809448.asia-east1.run.app',
  });
  assert.equal(previewUrls.isStableProductionUrl, false);

  const stableUrls = resolveProductionUrls({
    APP_URL: 'https://localboostanalysis-628429809448.asia-east1.run.app',
  });
  assert.equal(stableUrls.isStableProductionUrl, true);
  assert.equal(
    stableUrls.metaRedirectUri,
    'https://localboostanalysis-628429809448.asia-east1.run.app/auth/meta/callback'
  );
  assert.equal(
    stableUrls.whatsappWebhookUrl,
    'https://localboostanalysis-628429809448.asia-east1.run.app/api/webhooks/whatsapp'
  );
});


test('shared sender mode pins the approved identity and prevents legacy auto-reply ingestion', () => {
  const approved = {
    PBOS_WHATSAPP_SHARED_SENDER_ENABLED: '1',
    PBOS_WHATSAPP_INBOX_WORKER_ENABLED: '1',
    WHATSAPP_PHONE_NUMBER_ID: PAANAGAM_WHATSAPP_CONFIG.phoneNumberId,
    WHATSAPP_WABA_ID: PAANAGAM_WHATSAPP_CONFIG.wabaId,
    WHATSAPP_META_APP_ID: PAANAGAM_WHATSAPP_CONFIG.metaAppId,
    WHATSAPP_META_APP_SECRET: 'unit-test-messaging-secret',
    META_APP_SECRET: 'unit-test-marketing-secret',
  };
  assert.equal(isPbosSharedWhatsappSenderReady({}), true);
  assert.equal(isPbosSharedWhatsappSenderReady(approved), true);
  for (const key of ['PBOS_WHATSAPP_INBOX_WORKER_ENABLED', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_WABA_ID', 'WHATSAPP_META_APP_ID', 'WHATSAPP_META_APP_SECRET'] as const) {
    assert.equal(isPbosSharedWhatsappSenderReady({ ...approved, [key]: '' }), false, key);
  }
  assert.equal(isPbosSharedWhatsappSenderReady({ ...approved, WHATSAPP_PHONE_NUMBER_ID: '999999999999998' }), false);
  assert.equal(isPbosSharedWhatsappSenderReady({ ...approved, META_APP_SECRET: approved.WHATSAPP_META_APP_SECRET }), false);
});
