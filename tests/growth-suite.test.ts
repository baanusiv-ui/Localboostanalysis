import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_ORIGIN,
  DEFAULT_GROWTH_SUITE_CREDS,
  GOOGLE_CLIENT_ID,
  META_APP_ID,
  META_CONFIG_ID,
  WHATSAPP_DEV_CONSOLE_URL,
  WHATSAPP_GRAPH_API_VERSION,
  WHATSAPP_META_APP_ID,
  WHATSAPP_PHONE_NUMBER_ID,
  WHATSAPP_PRIMARY_ID,
  WHATSAPP_WABA_ID,
  analyzeFeedbackClientSide,
  bindFacebookPageToCredentials,
  bindGoogleLocationToCredentials,
  bindWhatsAppToCredentials,
  buildWhatsAppReceiptText,
  buildWhatsAppWaMeLink,
  disconnectGoogleFromCredentials,
  disconnectMetaFromCredentials,
  disconnectWhatsAppFromCredentials,
  fetchFacebookManagedPages,
  fetchFacebookRatingsAndCommentsDirect,
  fetchGmbReviewsDirect,
  fetchGoogleBusinessLocationsDirect,
  fetchInstagramCommentsDirect,
  formatIndianWhatsAppNumber,
  generateCaptionClientSide,
  generateReplyClientSide,
  getEnvDefaultAppConfig,
  postDirectPlatformReply,
  publishFacebookPhotoBlob,
  publishToFacebookFeed,
  publishToGmbLocalPost,
  publishToInstagramMedia,
  sendWhatsAppReceiptDirect,
  verifyAndResolveWhatsAppPrimaryId,
  verifyGoogleLocation,
  verifyMetaPageAndInstagram,
  type GrowthSuiteCredentials,
} from '../src/lib/growthSuiteClient.ts';
import {
  analyseUnifiedGrowthSuiteReviewsWithGemini,
  generateGrowthSuiteCaptionWithGemini,
  generateGrowthSuiteReplyWithGemini,
} from '../src/services/reviews-intelligence.ts';

function makeCreds(overrides: Partial<GrowthSuiteCredentials> = {}): GrowthSuiteCredentials {
  return {
    ...DEFAULT_GROWTH_SUITE_CREDS,
    metaAccessToken: 'meta-token-abc',
    facebookPageId: '1461618607026081',
    facebookPageName: 'Paanagam',
    instagramBusinessId: '17841447844527005',
    instagramUsername: '@paanagam.cafe',
    metaConnected: true,
    googleAccessToken: 'ya29.google-token',
    googleAccountId: '100200300',
    googleLocationId: '400500600',
    googleLocationTitle: 'Paanagam Café',
    googleConnected: true,
    googleConnectionMode: 'gmb',
    ...overrides,
  };
}

describe('Meta & GMB Growth Suite 1-Click OAuth Discovery, Posting & AI Insights', () => {
  it('exposes hardcoded META_APP_ID & GOOGLE_CLIENT_ID and fetches /me/accounts pages with IG profile + bind/disconnect', async () => {
    const appCfg = getEnvDefaultAppConfig();
    assert.equal(META_APP_ID, '29188659877407279');
    assert.equal(META_CONFIG_ID, '1445505124333564');
    assert.equal(WHATSAPP_META_APP_ID, '2778182889262054');
    assert.equal(WHATSAPP_WABA_ID, '1153607770460877');
    assert.equal(WHATSAPP_PHONE_NUMBER_ID, '1538899789298059');
    assert.equal(WHATSAPP_GRAPH_API_VERSION, 'v27.0');
    assert.equal(typeof APP_ORIGIN, 'string');
    assert.equal(
      GOOGLE_CLIENT_ID,
      '316335710412-5gok8aj36uca0g106smka2g7kiu9f9m9.apps.googleusercontent.com'
    );
    assert.equal(appCfg.metaAppId, '29188659877407279');
    assert.equal(appCfg.whatsappMetaAppId, '2778182889262054');
    assert.equal(
      appCfg.googleClientId,
      '316335710412-5gok8aj36uca0g106smka2g7kiu9f9m9.apps.googleusercontent.com'
    );

    const pagesRes = await fetchFacebookManagedPages('fb-user-token-123', async (url) => {
      assert.ok(
        String(url).includes(
          '/me/accounts?fields=id,name,access_token,instagram_business_account{id,username,profile_picture_url}'
        )
      );
      return new Response(
        JSON.stringify({
          data: [
            {
              id: '1461618607026081',
              name: 'Paanagam Café',
              access_token: 'page-token-xyz',
              instagram_business_account: {
                id: '17841447844527005',
                username: 'paanagam.cafe',
                profile_picture_url: 'https://cdn.example.com/ig.jpg',
              },
            },
          ],
        }),
        { status: 200 }
      );
    });
    assert.equal(pagesRes.ok, true);
    assert.equal(pagesRes.pages.length, 1);
    assert.equal(pagesRes.pages[0].accessToken, 'page-token-xyz');
    assert.equal(pagesRes.pages[0].instagramBusinessAccount?.username, '@paanagam.cafe');

    const bound = bindFacebookPageToCredentials(DEFAULT_GROWTH_SUITE_CREDS, pagesRes.pages[0]);
    assert.equal(bound.metaConnected, true);
    assert.equal(bound.facebookPageName, 'Paanagam Café');
    assert.equal(bound.metaAccessToken, 'page-token-xyz');
    assert.equal(bound.instagramBusinessId, '17841447844527005');

    const disconnected = disconnectMetaFromCredentials(bound);
    assert.equal(disconnected.metaConnected, false);
    assert.equal(disconnected.metaAccessToken, '');
    assert.equal(disconnected.facebookPageId, '');

    const expiredRes = await fetchFacebookManagedPages('bad-tok', async () =>
      new Response(
        JSON.stringify({
          error: { code: 190, message: 'Error validating access token: Session expired.' },
        }),
        { status: 401 }
      )
    );
    assert.equal(expiredRes.ok, false);
    assert.match(expiredRes.errorAlert || '', /Continue with Facebook/i);
  });

  it('auto-detects Google Business accounts & locations + binds/disconnects cleanly', async () => {
    const locRes = await fetchGoogleBusinessLocationsDirect('ya29.oauth-user-token', async (url) => {
      const target = String(url);
      if (target.includes('mybusinessaccountmanagement.googleapis.com/v1/accounts')) {
        return new Response(
          JSON.stringify({
            accounts: [{ name: 'accounts/100200', accountName: 'Paanagam Hospitality' }],
          }),
          { status: 200 }
        );
      }
      assert.ok(
        target.includes(
          'mybusinessbusinessinformation.googleapis.com/v1/accounts/100200/locations?readMask=name,title,storefrontAddress'
        )
      );
      return new Response(
        JSON.stringify({
          locations: [
            {
              name: 'locations/999888',
              title: 'Paanagam Café',
              storefrontAddress: {
                addressLines: ['3/15 Trichy Road'],
                locality: 'Trichy',
                administrativeArea: 'TN',
                postalCode: '620001',
              },
            },
          ],
        }),
        { status: 200 }
      );
    });

    assert.equal(locRes.ok, true);
    assert.equal(locRes.locations.length, 1);
    assert.equal(locRes.locations[0].accountId, '100200');
    assert.equal(locRes.locations[0].locationId, '999888');
    assert.equal(locRes.locations[0].title, 'Paanagam Café');
    assert.match(locRes.locations[0].formattedAddress, /3\/15 Trichy Road/);

    const bound = bindGoogleLocationToCredentials(
      DEFAULT_GROWTH_SUITE_CREDS,
      'ya29.oauth-user-token',
      locRes.locations[0]
    );
    assert.equal(bound.googleConnected, true);
    assert.equal(bound.googleLocationTitle, 'Paanagam Café');
    assert.equal(bound.googleAccountId, '100200');
    assert.equal(bound.googleLocationId, '999888');

    const disconnected = disconnectGoogleFromCredentials(bound);
    assert.equal(disconnected.googleConnected, false);
    assert.equal(disconnected.googleAccessToken, '');
    assert.equal(disconnected.googleLocationId, '');

    // Verify backwards-compatible verify helpers still behave cleanly
    const legacyMeta = await verifyMetaPageAndInstagram(
      { metaAccessToken: 'tok', facebookPageId: '146' },
      async () => new Response(JSON.stringify({ id: '146', name: 'Paanagam' }), { status: 200 })
    );
    assert.equal(legacyMeta.ok, true);

    const legacyGmb = await verifyGoogleLocation(
      { googleAccessToken: 'ya29.ok', googleAccountId: '100200', googleLocationId: '999888' },
      async () => new Response(JSON.stringify({ name: 'locations/999888', title: 'Paanagam' }), { status: 200 })
    );
    assert.equal(legacyGmb.ok, true);
  });

  it('publishes directly to Facebook /feed, Instagram two-step /media -> /media_publish, and GMB /localPosts', async () => {
    const fbOut = await publishToFacebookFeed(
      {
        pageId: '1461618607026081',
        accessToken: 'tok',
        message: 'Fresh Karupatti Coffee today!',
        imageUrl: 'https://cdn.example.com/coffee.jpg',
      },
      async (url, init) => {
        assert.ok(String(url).endsWith('/1461618607026081/feed'));
        const body = JSON.parse(String(init?.body || '{}'));
        assert.equal(body.message, 'Fresh Karupatti Coffee today!');
        assert.equal(body.link, 'https://cdn.example.com/coffee.jpg');
        return new Response(JSON.stringify({ id: 'fb_post_1' }), { status: 200 });
      }
    );
    assert.equal(fbOut.ok, true);
    assert.equal(fbOut.postId, 'fb_post_1');

    // Instagram validation blocks missing public image URL
    const igMissingImg = await publishToInstagramMedia({
      igUserId: '178414',
      accessToken: 'tok',
      caption: 'Hello IG',
      imageUrl: '',
    });
    assert.equal(igMissingImg.ok, false);
    assert.match(igMissingImg.errorAlert || '', /HTTPS image URL/i);

    // Instagram two-step publish
    const calls: string[] = [];
    const igOut = await publishToInstagramMedia(
      {
        igUserId: '178414',
        accessToken: 'tok',
        caption: 'Evening Filter Coffee!',
        imageUrl: 'https://cdn.example.com/coffee.jpg',
      },
      async (url, init) => {
        calls.push(String(url));
        if (String(url).endsWith('/media')) {
          return new Response(JSON.stringify({ id: 'creation_99' }), { status: 200 });
        }
        const body = JSON.parse(String(init?.body || '{}'));
        assert.equal(body.creation_id, 'creation_99');
        return new Response(JSON.stringify({ id: 'ig_pub_99' }), { status: 200 });
      }
    );
    assert.equal(igOut.ok, true);
    assert.equal(igOut.postId, 'ig_pub_99');
    assert.equal(calls.length, 2);

    // GMB STANDARD LocalPost
    const gmbOut = await publishToGmbLocalPost(
      {
        googleAccessToken: 'ya29.tok',
        accountId: '100',
        locationId: '200',
        summary: 'Morning filter coffee served from 5 AM!',
        imageUrl: 'https://cdn.example.com/coffee.jpg',
        ctaType: 'ORDER',
        ctaUrl: 'https://paanagam.in',
      },
      async (url, init) => {
        assert.ok(
          String(url).includes('mybusiness.googleapis.com/v4/accounts/100/locations/200/localPosts')
        );
        const body = JSON.parse(String(init?.body || '{}'));
        assert.equal(body.topicType, 'STANDARD');
        assert.equal(body.callToAction.actionType, 'ORDER');
        return new Response(JSON.stringify({ name: 'accounts/100/locations/200/localPosts/lp_1' }), {
          status: 200,
        });
      }
    );
    assert.equal(gmbOut.ok, true);

    // Facebook Page Photo upload from Canvas PNG Blob
    const sampleBlob = new Blob(['fake-png-bytes'], { type: 'image/png' });
    const fbPhotoOut = await publishFacebookPhotoBlob(
      {
        pageId: '1461618607026081',
        accessToken: 'tok',
        caption: 'Customer Love Card!',
        imageBlob: sampleBlob,
      },
      async (url, init) => {
        assert.ok(String(url).endsWith('/1461618607026081/photos'));
        assert.equal(init?.method, 'POST');
        assert.ok(init?.body instanceof FormData);
        assert.equal(init.body.get('caption'), 'Customer Love Card!');
        assert.equal(init.body.get('access_token'), 'tok');
        return new Response(JSON.stringify({ id: 'fb_photo_1', post_id: 'fb_post_photo_1' }), {
          status: 200,
        });
      }
    );
    assert.equal(fbPhotoOut.ok, true);
    assert.equal(fbPhotoOut.postId, 'fb_post_photo_1');
  });

  it('fetches GMB reviews, FB ratings/comments, IG comments & sends direct replies via mocked fetch', async () => {
    const creds = makeCreds();

    const gmbReviews = await fetchGmbReviewsDirect(
      {
        googleAccessToken: creds.googleAccessToken,
        accountId: creds.googleAccountId,
        locationId: creds.googleLocationId,
      },
      async () =>
        new Response(
          JSON.stringify({
            reviews: [
              {
                name: 'accounts/100200300/locations/400500600/reviews/rev_1',
                starRating: 'FIVE',
                comment: 'Great filter coffee and peaceful atmosphere!',
                createTime: '2026-11-24T09:00:00Z',
                reviewer: { displayName: 'Aravind' },
              },
            ],
          }),
          { status: 200 }
        )
    );
    assert.equal(gmbReviews.ok, true);
    assert.equal(gmbReviews.items.length, 1);

    const fbFeedback = await fetchFacebookRatingsAndCommentsDirect(
      { pageId: creds.facebookPageId, accessToken: creds.metaAccessToken },
      async (url) => {
        if (String(url).includes('/ratings')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  recommendation_type: 'positive',
                  review_text: 'Best Bun Muska!',
                  created_time: '2026-11-24T10:00:00Z',
                  reviewer: { id: 'u1', name: 'Meena' },
                  open_graph_story: { id: 'og_1' },
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'p_1',
                comments: {
                  data: [
                    {
                      id: 'fb_c_77',
                      from: { id: 'u2', name: 'Ravi' },
                      message: 'Service was a little slow during evening rush',
                      created_time: '2026-11-24T18:00:00Z',
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
    );
    assert.equal(fbFeedback.ok, true);
    assert.equal(fbFeedback.items.length, 2);

    const igFeedback = await fetchInstagramCommentsDirect(
      {
        igUserId: creds.instagramBusinessId,
        accessToken: creds.metaAccessToken,
        ownUsername: creds.instagramUsername,
      },
      async () =>
        new Response(
          JSON.stringify({
            data: [
              {
                id: 'm_1',
                comments: {
                  data: [
                    {
                      id: 'ig_c_55',
                      username: 'coffee_lover',
                      text: 'Karupatti coffee pricing & quality super!',
                      timestamp: '2026-11-24T19:00:00Z',
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        )
    );
    assert.equal(igFeedback.ok, true);
    assert.equal(igFeedback.items.length, 1);

    // Reply endpoints: GMB PUT, FB POST, IG POST
    const gmbReply = await postDirectPlatformReply(
      { item: gmbReviews.items[0], replyText: 'Thank you Aravind!', creds },
      async (url, init) => {
        assert.equal(init?.method, 'PUT');
        assert.ok(String(url).endsWith('/reviews/rev_1/reply'));
        return new Response(JSON.stringify({ comment: 'Thank you Aravind!' }), { status: 200 });
      }
    );
    assert.equal(gmbReply.ok, true);

    const fbCommentItem = fbFeedback.items.find((i) => i.kind === 'fb_comment')!;
    const fbReply = await postDirectPlatformReply(
      { item: fbCommentItem, replyText: 'Thank you for letting us know Ravi!', creds },
      async (url, init) => {
        assert.equal(init?.method, 'POST');
        assert.ok(String(url).endsWith('/fb_c_77/comments'));
        return new Response(JSON.stringify({ id: 'rep_1' }), { status: 200 });
      }
    );
    assert.equal(fbReply.ok, true);

    const igReply = await postDirectPlatformReply(
      { item: igFeedback.items[0], replyText: 'Glad you loved it!', creds },
      async (url, init) => {
        assert.equal(init?.method, 'POST');
        assert.ok(String(url).endsWith('/ig_c_55/replies'));
        return new Response(JSON.stringify({ id: 'ig_rep_1' }), { status: 200 });
      }
    );
    assert.equal(igReply.ok, true);
  });

  it('runs Gemini caption writer, unified review analysis (breakdown + themes + 3 steps), and reply draft in deterministic mode', async () => {
    const prev = process.env.AI_PROVIDER;
    process.env.AI_PROVIDER = 'deterministic';

    try {
      const cap = await generateGrowthSuiteCaptionWithGemini({
        topicOrOffer: 'Warm Ginger Honey Tea for monsoon evenings',
        restaurantName: 'Paanagam Café',
      });
      assert.ok(cap.unifiedCaption.length > 10);
      assert.ok(cap.instagramCaption.includes('#'));

      const analysis = await analyseUnifiedGrowthSuiteReviewsWithGemini({
        restaurantName: 'Paanagam Café',
        items: [
          {
            id: '1',
            platform: 'google_business',
            kind: 'gmb_review',
            author: 'A',
            rating: 5,
            text: 'Filter coffee taste & ambience superb!',
            createdAt: '2026-11-24T10:00:00Z',
          },
          {
            id: '2',
            platform: 'facebook',
            kind: 'fb_comment',
            author: 'B',
            rating: 2,
            text: 'Slow service and waiting time was high',
            createdAt: '2026-11-24T12:00:00Z',
          },
        ],
      });

      assert.equal(analysis.totalAnalyzed, 2);
      assert.equal(analysis.overallStarRating, 3.5);
      assert.equal(analysis.actionableImprovements.length, 3);
      assert.ok(analysis.topPraise.length >= 1);

      const reply = await generateGrowthSuiteReplyWithGemini({
        restaurantName: 'Paanagam Café',
        platform: 'Google Business',
        author: 'A',
        rating: 5,
        text: 'Loved the Filter Coffee!',
      });
      assert.ok(reply.replyText.length > 10);
    } finally {
      if (prev === undefined) delete process.env.AI_PROVIDER;
      else process.env.AI_PROVIDER = prev;
    }
  });

  it('separates WHATSAPP_META_APP_ID = 2778182889262054, WABA 1153607770460877 & Phone ID 1538899789298059, sends +91 receipts via /v27.0/1538899789298059/messages, runs client-side AI helpers, and schedules native Facebook posts', async () => {
    assert.equal(META_APP_ID, '29188659877407279');
    assert.equal(WHATSAPP_META_APP_ID, '2778182889262054');
    assert.equal(WHATSAPP_WABA_ID, '1153607770460877');
    assert.equal(WHATSAPP_PRIMARY_ID, '1153607770460877');
    assert.equal(WHATSAPP_PHONE_NUMBER_ID, '1538899789298059');
    assert.equal(
      WHATSAPP_DEV_CONSOLE_URL,
      'https://developers.facebook.com/apps/2778182889262054/whatsapp-business/wa-dev-console/'
    );
    assert.equal(DEFAULT_GROWTH_SUITE_CREDS.whatsappWabaId, '1153607770460877');
    assert.equal(DEFAULT_GROWTH_SUITE_CREDS.whatsappPrimaryId, '1153607770460877');
    assert.equal(DEFAULT_GROWTH_SUITE_CREDS.whatsappPhoneNumberId, '1538899789298059');

    // Verify & Auto-Resolve phone_number_id 1538899789298059
    const resolved = await verifyAndResolveWhatsAppPrimaryId('wa-token-secret', async (url) => {
      assert.ok(
        String(url).includes(
          'https://graph.facebook.com/v27.0/1538899789298059?fields=id,display_phone_number,verified_name'
        )
      );
      return new Response(
        JSON.stringify({
          id: '1538899789298059',
          display_phone_number: '+91 94887 13616',
          verified_name: 'Paanagam Messaging',
        }),
        { status: 200 }
      );
    });

    assert.equal(resolved.ok, true);
    assert.equal(resolved.wabaId, '1153607770460877');
    assert.equal(resolved.primaryId, '1153607770460877');
    assert.equal(resolved.phoneNumberId, '1538899789298059');
    assert.equal(resolved.displayPhoneNumber, '+91 94887 13616');
    assert.equal(resolved.verifiedName, 'Paanagam Messaging');

    const boundWa = bindWhatsAppToCredentials(DEFAULT_GROWTH_SUITE_CREDS, {
      accessToken: 'wa-token-secret',
      phoneNumberId: resolved.phoneNumberId,
      displayPhoneNumber: resolved.displayPhoneNumber,
      verifiedName: resolved.verifiedName,
    });
    assert.equal(boundWa.whatsappConnected, true);
    assert.equal(boundWa.whatsappWabaId, '1153607770460877');
    assert.equal(boundWa.whatsappPrimaryId, '1153607770460877');
    assert.equal(boundWa.whatsappPhoneNumberId, '1538899789298059');

    const disconnectedWa = disconnectWhatsAppFromCredentials(boundWa);
    assert.equal(disconnectedWa.whatsappConnected, false);
    assert.equal(disconnectedWa.whatsappWabaId, '1153607770460877');
    assert.equal(disconnectedWa.whatsappPhoneNumberId, '1538899789298059');

    // +91 Auto-Formatting for 10-digit Indian customer numbers
    const formattedPhone = formatIndianWhatsAppNumber('98765 43210');
    assert.equal(formattedPhone.e164Digits, '919876543210');
    assert.equal(formattedPhone.formattedDisplay, '+91 98765 43210');
    assert.equal(formattedPhone.valid, true);

    const receiptBody = buildWhatsAppReceiptText({
      businessName: 'Paanagam Café',
      customerName: 'Arun Kumar',
      orderNumber: 'PNG-1024',
      itemsSummary: '2x Karupatti Filter Coffee (₹120)',
      totalAmount: 120,
      paymentMethod: 'UPI / GPay',
    });
    assert.match(receiptBody, /PNG-1024/);
    assert.match(receiptBody, /₹120/);

    const waMeLink = buildWhatsAppWaMeLink('9876543210', receiptBody);
    assert.ok(waMeLink.startsWith('https://wa.me/919876543210?text='));

    // Direct WhatsApp Cloud API Receipt Sender (POST /v27.0/1538899789298059/messages)
    const sent = await sendWhatsAppReceiptDirect(
      {
        accessToken: 'wa-token-secret',
        customerPhone: '9876543210',
        receiptText: receiptBody,
      },
      async (url, init) => {
        assert.equal(
          String(url),
          'https://graph.facebook.com/v27.0/1538899789298059/messages'
        );
        assert.equal(init?.method, 'POST');
        const body = JSON.parse(String(init?.body || '{}'));
        assert.equal(body.messaging_product, 'whatsapp');
        assert.equal(body.to, '919876543210');
        assert.equal(body.text.body, receiptBody);
        return new Response(
          JSON.stringify({ messages: [{ id: 'wamid.receipt_999' }] }),
          { status: 200 }
        );
      }
    );
    assert.equal(sent.ok, true);
    assert.equal(sent.messageId, 'wamid.receipt_999');
    assert.equal(sent.toPhone, '919876543210');

    // Pure client-side English/Tamil/Tanglish AI sentiment, reply & caption helpers
    const sampleItem = {
      id: 'fb_1',
      platform: 'facebook' as const,
      kind: 'fb_comment' as const,
      author: 'Karthik',
      rating: 5,
      text: 'Semma Karupatti coffee taste and super ambience!',
      createdAt: '2026-11-25T10:00:00Z',
      canReplyViaApi: true,
      replyTargetId: 'fb_1',
    };
    const clientAnalysis = analyzeFeedbackClientSide([sampleItem]);
    assert.equal(clientAnalysis.totalAnalyzed, 1);
    assert.equal(clientAnalysis.positivePct, 100);
    assert.equal(clientAnalysis.actionableImprovements.length, 3);

    const clientReply = generateReplyClientSide({
      businessName: 'Paanagam Café',
      review: sampleItem,
    });
    assert.ok(clientReply.includes('Karthik'));

    const clientCap = generateCaptionClientSide({
      businessName: 'Paanagam Café',
      topic: 'Fresh evening filter coffee',
    });
    assert.ok(clientCap.includes('#'));

    // Native Facebook scheduled_publish_time on /{page_id}/feed
    const futureUnix = Math.floor(Date.now() / 1000) + 3600;
    const fbScheduled = await publishToFacebookFeed(
      {
        pageId: '1461618607026081',
        accessToken: 'page-tok',
        message: 'Scheduled morning Karupatti Coffee post!',
        scheduledPublishTimeUnix: futureUnix,
      },
      async (url, init) => {
        assert.ok(String(url).endsWith('/1461618607026081/feed'));
        const body = JSON.parse(String(init?.body || '{}'));
        assert.equal(body.published, false);
        assert.equal(body.scheduled_publish_time, futureUnix);
        return new Response(JSON.stringify({ id: 'fb_sched_post_1' }), { status: 200 });
      }
    );
    assert.equal(fbScheduled.ok, true);
    assert.equal(fbScheduled.scheduledNativeOnMeta, true);
    assert.equal(fbScheduled.postId, 'fb_sched_post_1');
  });
});
