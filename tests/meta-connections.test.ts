import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveMetaChannelHealth } from '../src/components/modules/MetaConnectionsModule.tsx';
import {
  fetchAuthorizedMetaPages,
  fetchMetaAccountMetrics,
  normalizeMetaMetricsWindowDays,
} from '../src/services/meta-account-metrics.ts';
import {
  discoverMetaIdentitiesFromToken,
  syncGoogleBusinessPostsAndReviews,
} from '../src/services/social-platform-connectors.ts';
import type { Integration } from '../src/lib/api.ts';

function makeIntegration(overrides: Partial<Integration>): Integration {
  return {
    id: 1,
    restaurantId: 101,
    provider: 'facebook',
    accountIdentity: 'Paanagam (Page 123456)',
    status: 'connected',
    permissions: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'],
    lastSyncAt: '2026-11-22T10:00:00.000Z',
    tokenExpiresAt: '2027-01-20T10:00:00.000Z',
    metadata: {
      storageMode: 'server_encrypted_aes256_gcm',
      metaId: '29188659877407279',
      facebookPageId: '123456',
    },
    ...overrides,
  };
}

test('deriveMetaChannelHealth reports oauth_connected for vaulted non-expiring token', () => {
  const now = Date.parse('2026-11-22T12:00:00.000Z');
  const health = deriveMetaChannelHealth(makeIntegration({}), now);
  assert.equal(health.state, 'oauth_connected');
  assert.equal(health.requiresReauth, false);
  assert.ok((health.daysUntilExpiry ?? 0) > 30);
});

test('deriveMetaChannelHealth reports token_expiring when within 7 days of expiry', () => {
  const now = Date.parse('2026-11-22T12:00:00.000Z');
  const health = deriveMetaChannelHealth(
    makeIntegration({ tokenExpiresAt: '2026-11-26T12:00:00.000Z' }),
    now
  );
  assert.equal(health.state, 'token_expiring');
  assert.equal(health.requiresReauth, true);
  assert.equal(health.daysUntilExpiry, 4);
});

test('deriveMetaChannelHealth reports token_expired when expiry timestamp is in the past', () => {
  const now = Date.parse('2026-11-22T12:00:00.000Z');
  const health = deriveMetaChannelHealth(
    makeIntegration({ tokenExpiresAt: '2026-11-20T12:00:00.000Z' }),
    now
  );
  assert.equal(health.state, 'token_expired');
  assert.equal(health.requiresReauth, true);
  assert.equal(health.daysUntilExpiry, 0);
});

test('deriveMetaChannelHealth reports id_linked_pending_oauth when only metaId is saved', () => {
  const now = Date.parse('2026-11-22T12:00:00.000Z');
  const health = deriveMetaChannelHealth(
    makeIntegration({
      tokenExpiresAt: null,
      metadata: { storageMode: 'configured_meta_id', metaId: '29188659877407279' },
    }),
    now
  );
  assert.equal(health.state, 'id_linked_pending_oauth');
  assert.equal(health.requiresReauth, true);
});

test('deriveMetaChannelHealth handles disconnected, missing, and error integrations', () => {
  assert.equal(deriveMetaChannelHealth(undefined).state, 'disconnected');
  assert.equal(deriveMetaChannelHealth(makeIntegration({ status: 'disconnected' })).state, 'disconnected');
  assert.equal(deriveMetaChannelHealth(makeIntegration({ status: 'error' })).state, 'error');
});

test('normalizeMetaMetricsWindowDays restricts values strictly to 7, 14, or 28', () => {
  assert.equal(normalizeMetaMetricsWindowDays(7), 7);
  assert.equal(normalizeMetaMetricsWindowDays('14'), 14);
  assert.equal(normalizeMetaMetricsWindowDays(28), 28);
  assert.equal(normalizeMetaMetricsWindowDays(999), 28);
  assert.equal(normalizeMetaMetricsWindowDays('invalid'), 28);
});

test('fetchMetaAccountMetrics returns oauth_required without fabricating data when no token exists', async () => {
  const report = await fetchMetaAccountMetrics({
    userAccessToken: null,
    pageAccessToken: null,
    facebookPageId: '123456789',
    instagramBusinessId: '987654321',
    windowDays: 7,
    now: new Date('2026-11-22T12:00:00Z'),
  });

  assert.equal(report.status, 'oauth_required');
  assert.equal(report.hasVaultToken, false);
  assert.equal(report.totals.reach, null);
  assert.equal(report.totals.engagement, null);
  assert.equal(report.totals.netFollowerGrowth, null);
  assert.deepEqual(report.dailySeries, []);
  assert.ok(report.missingPermissions.includes('read_insights'));
  assert.ok(report.missingPermissions.includes('instagram_manage_insights'));
});

test('fetchMetaAccountMetrics aggregates Facebook and Instagram reach, engagement, follower growth, and deltas', async () => {
  const jsonResponse = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);

    // Facebook profile
    if (url.includes('/11111111?fields=')) {
      return jsonResponse({ id: '11111111', name: 'Paanagam Cafe', followers_count: 1050 });
    }
    // Facebook reach & engagement (current vs prior)
    if (url.includes('/11111111/insights?metric=page_impressions_unique,page_post_engagements')) {
      const isCurrent = url.includes('since=1794787200'); // 2026-11-16T00:00:00Z
      return jsonResponse({
        data: [
          {
            name: 'page_impressions_unique',
            values: isCurrent
              ? [
                  { end_time: '2026-11-21T08:00:00+0000', value: 600 },
                  { end_time: '2026-11-22T08:00:00+0000', value: 400 },
                ]
              : [{ end_time: '2026-11-14T08:00:00+0000', value: 800 }],
          },
          {
            name: 'page_post_engagements',
            values: isCurrent
              ? [
                  { end_time: '2026-11-21T08:00:00+0000', value: 60 },
                  { end_time: '2026-11-22T08:00:00+0000', value: 40 },
                ]
              : [{ end_time: '2026-11-14T08:00:00+0000', value: 80 }],
          },
        ],
      });
    }
    // Facebook New Pages follows/unfollows
    if (url.includes('/11111111/insights?metric=page_daily_follows_unique,page_daily_unfollows_unique')) {
      return jsonResponse({
        data: [
          {
            name: 'page_daily_follows_unique',
            values: [
              { end_time: '2026-11-21T08:00:00+0000', value: 30 },
              { end_time: '2026-11-22T08:00:00+0000', value: 25 },
            ],
          },
          {
            name: 'page_daily_unfollows_unique',
            values: [
              { end_time: '2026-11-21T08:00:00+0000', value: 3 },
              { end_time: '2026-11-22T08:00:00+0000', value: 2 },
            ],
          },
        ],
      });
    }

    // Instagram profile
    if (url.includes('/22222222?fields=')) {
      return jsonResponse({ id: '22222222', username: 'paanagam.cafe', followers_count: 2040 });
    }
    // Instagram reach
    if (url.includes('/22222222/insights?metric=reach')) {
      const isCurrent = url.includes('since=1794787200');
      return jsonResponse({
        data: [
          {
            name: 'reach',
            values: isCurrent
              ? [
                  { end_time: '2026-11-21T08:00:00+0000', value: 1200 },
                  { end_time: '2026-11-22T08:00:00+0000', value: 800 },
                ]
              : [{ end_time: '2026-11-14T08:00:00+0000', value: 1600 }],
          },
        ],
      });
    }
    // Instagram follower_count
    if (url.includes('/22222222/insights?metric=follower_count')) {
      return jsonResponse({
        data: [
          {
            name: 'follower_count',
            values: [
              { end_time: '2026-11-21T08:00:00+0000', value: 18 },
              { end_time: '2026-11-22T08:00:00+0000', value: 22 },
            ],
          },
        ],
      });
    }
    // Instagram total_interactions
    if (url.includes('/22222222/insights?metric=total_interactions')) {
      const isCurrent = url.includes('since=1794787200');
      return jsonResponse({
        data: [
          {
            name: 'total_interactions',
            values: isCurrent
              ? [
                  { end_time: '2026-11-21T08:00:00+0000', value: 140 },
                  { end_time: '2026-11-22T08:00:00+0000', value: 110 },
                ]
              : [{ end_time: '2026-11-14T08:00:00+0000', value: 200 }],
          },
        ],
      });
    }

    return jsonResponse({ data: [] });
  };

  const report = await fetchMetaAccountMetrics({
    userAccessToken: 'secret-user-token-xyz',
    pageAccessToken: 'secret-page-token-abc',
    facebookPageId: '11111111',
    instagramBusinessId: '22222222',
    windowDays: 7,
    now: new Date('2026-11-22T12:00:00Z'),
    fetchImpl: mockFetch,
  });

  assert.equal(report.status, 'connected');
  assert.equal(report.facebook.reach, 1000);
  assert.equal(report.facebook.engagement, 100);
  assert.equal(report.facebook.netFollowerGrowth, 50); // 55 follows - 5 unfollows
  assert.equal(report.facebook.followerGrowthPct, 5); // 50 / (1050 - 50) = 5%
  assert.equal(report.facebook.reachDeltaPct, 25); // (1000 - 800) / 800 = 25%

  assert.equal(report.instagram.accountName, '@paanagam.cafe');
  assert.equal(report.instagram.reach, 2000);
  assert.equal(report.instagram.engagement, 250);
  assert.equal(report.instagram.netFollowerGrowth, 40);
  assert.equal(report.instagram.followerGrowthPct, 2); // 40 / (2040 - 40) = 2%

  assert.equal(report.totals.reach, 3000);
  assert.equal(report.totals.engagement, 350);
  assert.equal(report.totals.followers, 3090);
  assert.equal(report.totals.netFollowerGrowth, 90);
  assert.equal(report.dailySeries.length, 2);
  assert.equal(report.dailySeries[0].date, '2026-11-21');
  assert.equal(report.dailySeries[0].totalReach, 1800);
  assert.equal(report.dailySeries[0].netFollowerGrowth, 45);
});

test('fetchMetaAccountMetrics scrubs access tokens from Graph API permission errors', async () => {
  const secretToken = 'EAAB_SUPER_SECRET_TOKEN_12345';
  const mockFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        error: {
          code: 200,
          message: `(#200) Requires pages_read_engagement permission for access_token=${secretToken}`,
        },
      }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    );

  const report = await fetchMetaAccountMetrics({
    userAccessToken: secretToken,
    facebookPageId: '11111111',
    instagramBusinessId: '22222222',
    windowDays: 28,
    fetchImpl: mockFetch,
  });

  assert.equal(report.status, 'permission_required');
  assert.ok(report.missingPermissions.includes('read_insights'));
  assert.ok(report.missingPermissions.includes('instagram_manage_insights'));
  assert.ok(!String(report.notice || '').includes(secretToken));
  assert.ok(!String(report.facebook.error || '').includes(secretToken));
  assert.ok(!String(report.instagram.error || '').includes(secretToken));
});

test('fetchMetaAccountMetrics treats Meta code 190 logged-out session as oauth_required without false missing scopes', async () => {
  const secretToken = 'EAAB_EXPIRED_SESSION_TOKEN_99999';
  const mockFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        error: {
          code: 190,
          error_subcode: 467,
          message: `Error validating access token: The session is invalid because the user logged out. access_token=${secretToken}`,
        },
      }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );

  const report = await fetchMetaAccountMetrics({
    userAccessToken: secretToken,
    facebookPageId: '11111111',
    instagramBusinessId: '22222222',
    windowDays: 28,
    fetchImpl: mockFetch,
  });

  assert.equal(report.status, 'oauth_required');
  assert.equal(report.hasVaultToken, false);
  assert.deepEqual(report.missingPermissions, []);
  assert.match(report.notice || '', /logged out|re-authenticate/i);
  assert.ok(!String(report.notice || '').includes(secretToken));
  assert.ok(!String(report.facebook.error || '').includes(secretToken));
  assert.ok(!String(report.instagram.error || '').includes(secretToken));
});

test('discoverMetaIdentitiesFromToken falls back to vaulted Page Access Token when User token logged out', async () => {
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('/me/accounts')) {
      return new Response(
        JSON.stringify({
          error: {
            code: 190,
            message: 'Error validating access token: The session is invalid because the user logged out.',
          },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('/1461618607026081?') && url.includes('PAGE_TOKEN_PERMANENT')) {
      return new Response(
        JSON.stringify({
          id: '1461618607026081',
          name: 'Paanagam',
          instagram_business_account: {
            id: '17841447844527005',
            username: 'paanagam.cafe',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ error: { message: 'unexpected' } }), { status: 400 });
  };

  const identity = await discoverMetaIdentitiesFromToken(
    {
      accessToken: 'EXPIRED_USER_TOKEN',
      pageAccessToken: 'PAGE_TOKEN_PERMANENT',
      pageId: '1461618607026081',
      pageName: 'Paanagam',
      instagramBusinessId: '17841447844527005',
      instagramHandle: '@paanagam.cafe',
      expiresAt: null,
    },
    mockFetch
  );

  assert.equal(identity.tokenExpired, false);
  assert.equal(identity.pageAccessToken, 'PAGE_TOKEN_PERMANENT');
  assert.equal(identity.pageId, '1461618607026081');
  assert.equal(identity.instagramBusinessId, '17841447844527005');
  assert.equal(identity.instagramHandle, '@paanagam.cafe');
});

test('syncGoogleBusinessPostsAndReviews formats and short-circuits mybusiness.googleapis.com disabled error on Firebase project 135557955895 without duplicating', async () => {
  const calledUrls: string[] = [];
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    calledUrls.push(url);
    if (url.includes('mybusiness.googleapis.com/v4/')) {
      return new Response(
        JSON.stringify({
          error: {
            code: 403,
            status: 'PERMISSION_DENIED',
            message:
              'Google My Business API has not been used in project 135557955895 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/mybusiness.googleapis.com/overview?project=135557955895 then retry.',
          },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({}), { status: 200 });
  };

  const result = await syncGoogleBusinessPostsAndReviews({
    restaurantId: 101,
    ownerUid: 'owner-1',
    gbpVault: {
      accessToken: 'ya29.firebase-popup-token',
      googleAccountName: 'accounts/111',
      selectedLocationName: 'accounts/111/locations/222',
      placeName: 'பானகம்',
      expiresAt: null,
    },
    existingReviews: [],
    menuNames: ['Paanagam'],
    fetchImpl: mockFetch,
  });

  // Short-circuited after localPosts failed — must NOT hit v4 /reviews endpoint
  assert.equal(calledUrls.filter((u) => u.includes('/reviews')).length, 0);
  assert.equal(result.account?.connectionStatus, 'connected');
  assert.match(result.errorMessage || '', /Firebase project 135557955895/i);
  assert.match(result.errorMessage || '', /Server OAuth/i);
  // Never duplicates the error string with " | "
  assert.equal((result.errorMessage || '').includes(' | '), false);
});

test('fetchMetaAccountMetrics handles (#100) invalid insights metric without falsely reporting missing OAuth scopes and falls back to page_media_view', async () => {
  const jsonResponse = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('/1461618607026081?fields=')) {
      return jsonResponse({ id: '1461618607026081', name: 'Paanagam', followers_count: 185 });
    }
    if (url.includes('/1461618607026081/insights?metric=page_impressions_unique,page_post_engagements')) {
      return jsonResponse(
        {
          error: {
            code: 100,
            message: '(#100) The value must be a valid insights metric',
          },
        },
        400
      );
    }
    if (url.includes('/1461618607026081/insights?metric=page_media_view')) {
      const isCurrent = url.includes('since=1794787200');
      return jsonResponse({
        data: [
          {
            name: 'page_media_view',
            values: [{ end_time: '2026-11-22T08:00:00+0000', value: isCurrent ? 310 : 200 }],
          },
        ],
      });
    }
    if (url.includes('/1461618607026081/insights?metric=page_post_engagements')) {
      const isCurrent = url.includes('since=1794787200');
      return jsonResponse({
        data: [
          {
            name: 'page_post_engagements',
            values: [{ end_time: '2026-11-22T08:00:00+0000', value: isCurrent ? 42 : 30 }],
          },
        ],
      });
    }
    if (url.includes('/17841447844527005?fields=')) {
      return jsonResponse({ id: '17841447844527005', username: 'paanagam.cafe', followers_count: 30 });
    }
    if (url.includes('/17841447844527005/insights?metric=reach')) {
      return jsonResponse({
        data: [{ name: 'reach', values: [{ end_time: '2026-11-22T08:00:00+0000', value: 72 }] }],
      });
    }
    if (url.includes('/17841447844527005/insights?metric=total_interactions')) {
      return jsonResponse({
        data: [
          {
            name: 'total_interactions',
            values: [{ end_time: '2026-11-22T08:00:00+0000', value: 15 }],
          },
        ],
      });
    }
    return jsonResponse({ data: [] });
  };

  const report = await fetchMetaAccountMetrics({
    userAccessToken: 'EAAB_VALID_TOKEN',
    facebookPageId: '1461618607026081',
    instagramBusinessId: '17841447844527005',
    windowDays: 7,
    now: new Date('2026-11-22T12:00:00Z'),
    fetchImpl: mockFetch,
  });

  assert.equal(report.status, 'connected');
  assert.deepEqual(report.missingPermissions, []);
  assert.equal(report.facebook.connected, true);
  assert.equal(report.facebook.followers, 185);
  assert.equal(report.facebook.reach, 310);
  assert.equal(report.facebook.engagement, 42);
  assert.equal(report.instagram.connected, true);
  assert.equal(report.instagram.followers, 30);
});

test('fetchAuthorizedMetaPages resolves Page via /me when /me/accounts returns (#100) nonexisting field (accounts) for a Page Access Token', async () => {
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('/me/accounts')) {
      return new Response(
        JSON.stringify({
          error: {
            code: 100,
            message: '(#100) Tried accessing nonexisting field (accounts)',
          },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('/me?fields=')) {
      return new Response(
        JSON.stringify({
          id: '1461618607026081',
          name: 'Paanagam',
          category: 'Cafe',
          instagram_business_account: {
            id: '17841447844527005',
            username: 'paanagam.cafe',
            name: 'Paanagam Cafe',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({}), { status: 404 });
  };

  const result = await fetchAuthorizedMetaPages({
    accessToken: 'EAAB_PAGE_SCOPED_TOKEN',
    includePageAccessToken: true,
    fetchImpl: mockFetch,
  });

  assert.equal(result.ok, true);
  assert.equal(result.httpStatus, 200);
  assert.equal(result.tokenType, 'page_access_token');
  assert.equal(result.pages.length, 1);
  assert.equal(result.pages[0].id, '1461618607026081');
  assert.equal(result.pages[0].name, 'Paanagam');
  assert.equal(result.pages[0].accessToken, 'EAAB_PAGE_SCOPED_TOKEN');
  assert.equal(result.pages[0].instagramBusinessAccount?.id, '17841447844527005');
  assert.equal(result.pages[0].instagramBusinessAccount?.username, 'paanagam.cafe');
  assert.match(result.notice || '', /Page Access Token/i);
});

