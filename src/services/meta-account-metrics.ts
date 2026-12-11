/**
 * Meta Graph API v21.0 Account Metrics Service
 *
 * Fetches verified Reach, Engagement, and Follower Growth metrics for linked
 * Facebook Pages and Instagram Business accounts.
 *
 * Security & Integrity Rules:
 * - Strictly pins outbound requests to https://graph.facebook.com/v21.0
 * - Validates numeric Meta object IDs before constructing Graph API paths
 * - Never leaks access tokens into error messages or returned payloads
 * - Never fabricates synthetic numbers when OAuth permissions or data are missing
 */

export type MetaMetricsWindowDays = 7 | 14 | 28;

export interface MetaAccountMetricSummary {
  connected: boolean;
  accountId: string | null;
  accountName: string | null;
  reach: number | null;
  priorReach: number | null;
  reachDeltaPct: number | null;
  engagement: number | null;
  priorEngagement: number | null;
  engagementDeltaPct: number | null;
  engagementRatePct: number | null;
  followers: number | null;
  netFollowerGrowth: number | null;
  newFollowers: number | null;
  unfollows: number | null;
  followerGrowthPct: number | null;
  error: string | null;
}

export interface MetaAccountDailyPoint {
  date: string;
  fbReach: number;
  igReach: number;
  totalReach: number;
  fbEngagement: number;
  igEngagement: number;
  totalEngagement: number;
  fbFollowerGrowth: number;
  igFollowerGrowth: number;
  netFollowerGrowth: number;
}

export interface MetaAccountMetricsReport {
  status: 'connected' | 'partial' | 'oauth_required' | 'permission_required' | 'error';
  windowDays: MetaMetricsWindowDays;
  startDate: string;
  endDate: string;
  fetchedAt: string;
  hasVaultToken: boolean;
  totals: {
    reach: number | null;
    priorReach: number | null;
    reachDeltaPct: number | null;
    engagement: number | null;
    priorEngagement: number | null;
    engagementDeltaPct: number | null;
    engagementRatePct: number | null;
    followers: number | null;
    netFollowerGrowth: number | null;
    followerGrowthPct: number | null;
  };
  facebook: MetaAccountMetricSummary;
  instagram: MetaAccountMetricSummary;
  dailySeries: MetaAccountDailyPoint[];
  missingPermissions: string[];
  notice: string | null;
}

type FetchLike = typeof fetch;

const GRAPH_API_BASE = 'https://graph.facebook.com/v21.0';
const META_NUMERIC_ID_RE = /^[0-9]{4,40}$/;

export function normalizeMetaMetricsWindowDays(raw: unknown): MetaMetricsWindowDays {
  const n = Number(raw);
  if (n === 7) return 7;
  if (n === 14) return 14;
  return 28;
}

function formatUtcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function normalizeDateKey(raw: unknown): string | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString().slice(0, 10) : null;
}

function computePercentDelta(current: number | null, prior: number | null): number | null {
  if (current === null || prior === null || prior <= 0) return null;
  return Math.round(((current - prior) / prior) * 1000) / 10;
}

function computeFollowerGrowthPct(
  currentFollowers: number | null,
  netGrowth: number | null
): number | null {
  if (currentFollowers === null || netGrowth === null) return null;
  const startFollowers = currentFollowers - netGrowth;
  if (startFollowers <= 0) return null;
  return Math.round((netGrowth / startFollowers) * 1000) / 10;
}

function computeEngagementRatePct(
  engagement: number | null,
  reach: number | null
): number | null {
  if (engagement === null || reach === null || reach <= 0) return null;
  return Math.round((engagement / reach) * 1000) / 10;
}

function sanitizeGraphError(message: string, tokensToScrub: Array<string | null | undefined>): string {
  let clean = String(message || 'Meta Graph API request failed.').slice(0, 320);
  for (const tok of tokensToScrub) {
    const trimmed = String(tok || '').trim();
    if (trimmed.length >= 6) {
      clean = clean.split(trimmed).join('[redacted]');
    }
  }
  return clean.replace(/access_token=[^&\s]+/gi, 'access_token=[redacted]');
}

function sumOptionalNumbers(values: Array<number | null>): number | null {
  const present = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (present.length === 0) return null;
  return Math.round(present.reduce((acc, n) => acc + n, 0));
}

function extractInsightSeries(
  dataArr: any[],
  metricName: string
): Array<{ date: string | null; value: number }> {
  const metric = dataArr.find((m: any) => m?.name === metricName);
  if (!metric) return [];

  if (Array.isArray(metric.values) && metric.values.length > 0) {
    const points: Array<{ date: string | null; value: number }> = [];
    for (const v of metric.values) {
      const n = typeof v?.value === 'number' ? v.value : Number(v?.value);
      if (Number.isFinite(n)) {
        points.push({ date: normalizeDateKey(v?.end_time), value: n });
      }
    }
    return points;
  }

  const totalVal = Number(metric?.total_value?.value);
  if (Number.isFinite(totalVal)) {
    return [{ date: null, value: totalVal }];
  }

  return [];
}

function sumSeries(points: Array<{ date: string | null; value: number }>): number | null {
  if (points.length === 0) return null;
  return Math.round(points.reduce((acc, p) => acc + p.value, 0));
}

function isMetaSessionExpiredError(err: any): boolean {
  const code = Number(err?.code);
  const msg = String(err?.message || '');
  return (
    code === 190 ||
    /error validating access token|session is invalid|user logged out|session has expired|invalid oauth access token/i.test(
      msg
    )
  );
}

function isMetaPermissionError(err: any): boolean {
  if (isMetaSessionExpiredError(err)) return false;
  const code = Number(err?.code);
  const status = Number(err?.status);
  const msg = String(err?.message || '');
  if (/must be a valid insights metric|invalid insights metric|nonexisting field/i.test(msg)) {
    return false;
  }
  return (
    status === 401 ||
    status === 403 ||
    code === 10 ||
    code === 200 ||
    /permission|requires .* scope|oauth.*denied|not authorized|capability/i.test(msg)
  );
}

function isMetaInvalidInsightsMetricError(err: any): boolean {
  if (isMetaSessionExpiredError(err) || isMetaPermissionError(err)) return false;
  const code = Number(err?.code);
  const msg = String(err?.message || '');
  return (
    code === 100 ||
    /must be a valid insights metric|invalid insights metric|deprecated/i.test(msg)
  );
}

function emptyAccountSummary(
  accountId: string | null,
  accountName: string | null,
  error: string | null = null
): MetaAccountMetricSummary {
  return {
    connected: false,
    accountId,
    accountName,
    reach: null,
    priorReach: null,
    reachDeltaPct: null,
    engagement: null,
    priorEngagement: null,
    engagementDeltaPct: null,
    engagementRatePct: null,
    followers: null,
    netFollowerGrowth: null,
    newFollowers: null,
    unfollows: null,
    followerGrowthPct: null,
    error,
  };
}

export async function fetchMetaAccountMetrics(params: {
  userAccessToken?: string | null;
  pageAccessToken?: string | null;
  facebookPageId?: string | null;
  facebookPageName?: string | null;
  instagramBusinessId?: string | null;
  instagramHandle?: string | null;
  windowDays?: MetaMetricsWindowDays;
  now?: Date;
  fetchImpl?: FetchLike;
}): Promise<MetaAccountMetricsReport> {
  const windowDays = normalizeMetaMetricsWindowDays(params.windowDays);
  const now = params.now || new Date();
  const fetchFn = params.fetchImpl || fetch;

  const endUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const startUtc = new Date(endUtc.getTime() - (windowDays - 1) * 24 * 60 * 60 * 1000);
  const priorEndUtc = new Date(startUtc.getTime() - 24 * 60 * 60 * 1000);
  const priorStartUtc = new Date(priorEndUtc.getTime() - (windowDays - 1) * 24 * 60 * 60 * 1000);

  const startDate = formatUtcDate(startUtc);
  const endDate = formatUtcDate(endUtc);
  const priorStartDate = formatUtcDate(priorStartUtc);
  const priorEndDate = formatUtcDate(priorEndUtc);

  const sinceCurrent = Math.floor(Date.parse(`${startDate}T00:00:00Z`) / 1000);
  const untilCurrent = Math.floor(Date.parse(`${endDate}T23:59:59Z`) / 1000);
  const sincePrior = Math.floor(Date.parse(`${priorStartDate}T00:00:00Z`) / 1000);
  const untilPrior = Math.floor(Date.parse(`${priorEndDate}T23:59:59Z`) / 1000);

  const userToken = String(params.userAccessToken || '').trim();
  const pageToken = String(params.pageAccessToken || '').trim();
  const effectiveFbToken = pageToken || userToken;
  const effectiveIgToken = userToken || pageToken;
  const tokensToScrub = [userToken, pageToken];

  const rawFbId = String(params.facebookPageId || '').trim();
  const fbPageId = META_NUMERIC_ID_RE.test(rawFbId) ? rawFbId : null;
  const rawIgId = String(params.instagramBusinessId || '').trim();
  const igBusinessId = META_NUMERIC_ID_RE.test(rawIgId) ? rawIgId : null;

  const fetchedAt = now.toISOString();

  if (!effectiveFbToken && !effectiveIgToken) {
    return {
      status: 'oauth_required',
      windowDays,
      startDate,
      endDate,
      fetchedAt,
      hasVaultToken: false,
      totals: {
        reach: null,
        priorReach: null,
        reachDeltaPct: null,
        engagement: null,
        priorEngagement: null,
        engagementDeltaPct: null,
        engagementRatePct: null,
        followers: null,
        netFollowerGrowth: null,
        followerGrowthPct: null,
      },
      facebook: emptyAccountSummary(fbPageId, params.facebookPageName || null),
      instagram: emptyAccountSummary(igBusinessId, params.instagramHandle || null),
      dailySeries: [],
      missingPermissions: ['read_insights', 'pages_read_engagement', 'instagram_manage_insights'],
      notice:
        'Authorize via Meta OAuth2 to fetch live reach, engagement, and follower growth metrics from the Meta Graph API.',
    };
  }

  const dailyMap = new Map<
    string,
    {
      fbReach: number;
      igReach: number;
      fbEngagement: number;
      igEngagement: number;
      fbFollowerGrowth: number;
      igFollowerGrowth: number;
    }
  >();

  const addDaily = (
    dateStr: string | null,
    patch: Partial<{
      fbReach: number;
      igReach: number;
      fbEngagement: number;
      igEngagement: number;
      fbFollowerGrowth: number;
      igFollowerGrowth: number;
    }>
  ) => {
    if (!dateStr) return;
    const prev = dailyMap.get(dateStr) || {
      fbReach: 0,
      igReach: 0,
      fbEngagement: 0,
      igEngagement: 0,
      fbFollowerGrowth: 0,
      igFollowerGrowth: 0,
    };
    dailyMap.set(dateStr, {
      fbReach: prev.fbReach + (patch.fbReach || 0),
      igReach: prev.igReach + (patch.igReach || 0),
      fbEngagement: prev.fbEngagement + (patch.fbEngagement || 0),
      igEngagement: prev.igEngagement + (patch.igEngagement || 0),
      fbFollowerGrowth: prev.fbFollowerGrowth + (patch.fbFollowerGrowth || 0),
      igFollowerGrowth: prev.igFollowerGrowth + (patch.igFollowerGrowth || 0),
    });
  };

  const graphGet = async (pathAndQuery: string, token: string): Promise<any> => {
    const separator = pathAndQuery.includes('?') ? '&' : '?';
    const url = `${GRAPH_API_BASE}/${pathAndQuery}${separator}access_token=${encodeURIComponent(token)}`;
    const res = await fetchFn(url, { method: 'GET' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.error) {
      const err: any = new Error(
        sanitizeGraphError(json?.error?.message || `Meta Graph API HTTP ${res.status}`, tokensToScrub)
      );
      err.code = json?.error?.code;
      err.status = res.status;
      throw err;
    }
    return json;
  };

  const missingPermissions = new Set<string>();
  const notices: string[] = [];
  let sawSessionExpired = false;

  // 1. Facebook Page Metrics
  let facebookSummary = emptyAccountSummary(
    fbPageId,
    params.facebookPageName || null,
    fbPageId ? null : 'No Facebook Page ID linked yet. Select an authorized Page below.'
  );

  if (fbPageId && effectiveFbToken) {
    try {
      const encodedPageId = encodeURIComponent(fbPageId);
      const [pageInfo, coreCurrSettled, corePriorSettled, followsCurr] = await Promise.all([
        graphGet(`${encodedPageId}?fields=id,name,followers_count,fan_count`, effectiveFbToken),
        graphGet(
          `${encodedPageId}/insights?metric=page_impressions_unique,page_post_engagements&period=day&since=${sinceCurrent}&until=${untilCurrent}`,
          effectiveFbToken
        )
          .then((value) => ({ ok: true as const, value }))
          .catch((error) => ({ ok: false as const, error })),
        graphGet(
          `${encodedPageId}/insights?metric=page_impressions_unique,page_post_engagements&period=day&since=${sincePrior}&until=${untilPrior}`,
          effectiveFbToken
        )
          .then((value) => ({ ok: true as const, value }))
          .catch(() => ({ ok: true as const, value: { data: [] } })),
        graphGet(
          `${encodedPageId}/insights?metric=page_daily_follows_unique,page_daily_unfollows_unique&period=day&since=${sinceCurrent}&until=${untilCurrent}`,
          effectiveFbToken
        ).catch(() => null),
      ]);

      let reachMetricName = 'page_impressions_unique';
      let currData: any[] = [];
      let priorData: any[] = corePriorSettled.ok && Array.isArray(corePriorSettled.value?.data)
        ? corePriorSettled.value.data
        : [];
      let fbInsightWarning: string | null = null;

      if (coreCurrSettled.ok) {
        currData = Array.isArray(coreCurrSettled.value?.data) ? coreCurrSettled.value.data : [];
      } else {
        const coreErr = coreCurrSettled.error;
        if (isMetaSessionExpiredError(coreErr) || isMetaPermissionError(coreErr)) {
          throw coreErr;
        }
        if (isMetaInvalidInsightsMetricError(coreErr)) {
          // Meta deprecated page_impressions_unique on many Pages (#100 The value must be a valid insights metric).
          // Fall back independently to modern metrics: page_media_view / page_views_total and page_post_engagements.
          const [mediaViewCurr, viewsTotalCurr, postEngCurr] = await Promise.all([
            graphGet(
              `${encodedPageId}/insights?metric=page_media_view&period=day&since=${sinceCurrent}&until=${untilCurrent}`,
              effectiveFbToken
            ).catch(() => null),
            graphGet(
              `${encodedPageId}/insights?metric=page_views_total&period=day&since=${sinceCurrent}&until=${untilCurrent}`,
              effectiveFbToken
            ).catch(() => null),
            graphGet(
              `${encodedPageId}/insights?metric=page_post_engagements&period=day&since=${sinceCurrent}&until=${untilCurrent}`,
              effectiveFbToken
            ).catch(() => null),
          ]);

          if (Array.isArray(mediaViewCurr?.data) && mediaViewCurr.data.length > 0) {
            reachMetricName = 'page_media_view';
            currData.push(...mediaViewCurr.data);
          } else if (Array.isArray(viewsTotalCurr?.data) && viewsTotalCurr.data.length > 0) {
            reachMetricName = 'page_views_total';
            currData.push(...viewsTotalCurr.data);
          }
          if (Array.isArray(postEngCurr?.data)) {
            currData.push(...postEngCurr.data);
          }

          if (currData.length > 0) {
            const [priorReachRes, priorEngRes] = await Promise.all([
              graphGet(
                `${encodedPageId}/insights?metric=${reachMetricName}&period=day&since=${sincePrior}&until=${untilPrior}`,
                effectiveFbToken
              ).catch(() => ({ data: [] })),
              graphGet(
                `${encodedPageId}/insights?metric=page_post_engagements&period=day&since=${sincePrior}&until=${untilPrior}`,
                effectiveFbToken
              ).catch(() => ({ data: [] })),
            ]);
            priorData = [
              ...(Array.isArray(priorReachRes?.data) ? priorReachRes.data : []),
              ...(Array.isArray(priorEngRes?.data) ? priorEngRes.data : []),
            ];
          } else {
            fbInsightWarning = sanitizeGraphError(
              coreErr?.message || 'Facebook daily reach insights metric is unavailable on this Page.',
              tokensToScrub
            );
          }
        } else {
          fbInsightWarning = sanitizeGraphError(
            coreErr?.message || 'Facebook Insights partially unavailable.',
            tokensToScrub
          );
        }
      }

      const reachSeries = extractInsightSeries(currData, reachMetricName);
      const engagementSeries = extractInsightSeries(currData, 'page_post_engagements');
      for (const p of reachSeries) addDaily(p.date, { fbReach: p.value });
      for (const p of engagementSeries) addDaily(p.date, { fbEngagement: p.value });

      const reach = sumSeries(reachSeries);
      const engagement = sumSeries(engagementSeries);
      const priorReach = sumSeries(extractInsightSeries(priorData, reachMetricName));
      const priorEngagement = sumSeries(extractInsightSeries(priorData, 'page_post_engagements'));

      // Follower growth: prefer New Pages Experience daily follows/unfollows, fallback to Classic fan adds/removes
      let followsData = Array.isArray(followsCurr?.data) ? followsCurr.data : [];
      let addsSeries = extractInsightSeries(followsData, 'page_daily_follows_unique');
      let removesSeries = extractInsightSeries(followsData, 'page_daily_unfollows_unique');

      if (addsSeries.length === 0 && removesSeries.length === 0) {
        const classicFans = await graphGet(
          `${encodedPageId}/insights?metric=page_fan_adds_unique,page_fan_removes_unique&period=day&since=${sinceCurrent}&until=${untilCurrent}`,
          effectiveFbToken
        ).catch(() => ({ data: [] }));
        followsData = Array.isArray(classicFans?.data) ? classicFans.data : [];
        addsSeries = extractInsightSeries(followsData, 'page_fan_adds_unique');
        removesSeries = extractInsightSeries(followsData, 'page_fan_removes_unique');
      }

      const newFollowers = sumSeries(addsSeries);
      const unfollows = sumSeries(removesSeries);
      let netFollowerGrowth: number | null = null;
      if (newFollowers !== null || unfollows !== null) {
        netFollowerGrowth = (newFollowers ?? 0) - (unfollows ?? 0);
        for (const p of addsSeries) addDaily(p.date, { fbFollowerGrowth: p.value });
        for (const p of removesSeries) addDaily(p.date, { fbFollowerGrowth: -p.value });
      }

      const rawFollowers = Number(pageInfo?.followers_count ?? pageInfo?.fan_count);
      const followers = Number.isFinite(rawFollowers) ? Math.round(rawFollowers) : null;

      if (fbInsightWarning && reach === null && engagement === null) {
        notices.push(`Facebook Page (${pageInfo?.name || fbPageId}): ${fbInsightWarning}`);
      }

      facebookSummary = {
        connected: true,
        accountId: fbPageId,
        accountName: String(pageInfo?.name || params.facebookPageName || `Page ${fbPageId}`).trim(),
        reach,
        priorReach,
        reachDeltaPct: computePercentDelta(reach, priorReach),
        engagement,
        priorEngagement,
        engagementDeltaPct: computePercentDelta(engagement, priorEngagement),
        engagementRatePct: computeEngagementRatePct(engagement, reach),
        followers,
        netFollowerGrowth,
        newFollowers,
        unfollows,
        followerGrowthPct: computeFollowerGrowthPct(followers, netFollowerGrowth),
        error: fbInsightWarning,
      };
    } catch (err: any) {
      if (isMetaSessionExpiredError(err)) {
        sawSessionExpired = true;
      } else if (isMetaPermissionError(err)) {
        missingPermissions.add('read_insights');
        missingPermissions.add('pages_read_engagement');
      }
      const msg = sanitizeGraphError(err?.message || 'Facebook Insights unavailable.', tokensToScrub);
      facebookSummary = emptyAccountSummary(fbPageId, params.facebookPageName || null, msg);
      notices.push(`Facebook Page: ${msg}`);
    }
  }

  // 2. Instagram Business Metrics
  let instagramSummary = emptyAccountSummary(
    igBusinessId,
    params.instagramHandle || null,
    igBusinessId ? null : 'No Instagram Business account linked to the active Facebook Page.'
  );

  if (igBusinessId && effectiveIgToken) {
    try {
      const encodedIgId = encodeURIComponent(igBusinessId);
      const [igProfile, igReachCurr, igReachPrior, igFollowerCurr, igInteractionsCurr, igInteractionsPrior] =
        await Promise.all([
          graphGet(`${encodedIgId}?fields=id,username,name,followers_count,media_count`, effectiveIgToken),
          graphGet(
            `${encodedIgId}/insights?metric=reach&period=day&since=${sinceCurrent}&until=${untilCurrent}`,
            effectiveIgToken
          ),
          graphGet(
            `${encodedIgId}/insights?metric=reach&period=day&since=${sincePrior}&until=${untilPrior}`,
            effectiveIgToken
          ).catch(() => ({ data: [] })),
          graphGet(
            `${encodedIgId}/insights?metric=follower_count&period=day&since=${sinceCurrent}&until=${untilCurrent}`,
            effectiveIgToken
          ).catch(() => ({ data: [] })),
          graphGet(
            `${encodedIgId}/insights?metric=total_interactions&metric_type=time_series&period=day&since=${sinceCurrent}&until=${untilCurrent}`,
            effectiveIgToken
          ).catch(() => null),
          graphGet(
            `${encodedIgId}/insights?metric=total_interactions&metric_type=total_value&period=day&since=${sincePrior}&until=${untilPrior}`,
            effectiveIgToken
          ).catch(() => ({ data: [] })),
        ]);

      const reachSeries = extractInsightSeries(
        Array.isArray(igReachCurr?.data) ? igReachCurr.data : [],
        'reach'
      );
      for (const p of reachSeries) addDaily(p.date, { igReach: p.value });
      const reach = sumSeries(reachSeries);

      const priorReach = sumSeries(
        extractInsightSeries(Array.isArray(igReachPrior?.data) ? igReachPrior.data : [], 'reach')
      );

      const followerSeries = extractInsightSeries(
        Array.isArray(igFollowerCurr?.data) ? igFollowerCurr.data : [],
        'follower_count'
      );
      for (const p of followerSeries) addDaily(p.date, { igFollowerGrowth: p.value });
      const newFollowers = sumSeries(followerSeries);
      const netFollowerGrowth = newFollowers;

      let engagementSeries = extractInsightSeries(
        Array.isArray(igInteractionsCurr?.data) ? igInteractionsCurr.data : [],
        'total_interactions'
      );
      let engagement = sumSeries(engagementSeries);
      let priorEngagement = sumSeries(
        extractInsightSeries(
          Array.isArray(igInteractionsPrior?.data) ? igInteractionsPrior.data : [],
          'total_interactions'
        )
      );

      if (engagement !== null) {
        for (const p of engagementSeries) addDaily(p.date, { igEngagement: p.value });
      } else {
        // Fallback: aggregate verified likes + comments from recent Instagram media within window
        const igMedia = await graphGet(
          `${encodedIgId}/media?fields=id,timestamp,like_count,comments_count&limit=50`,
          effectiveIgToken
        ).catch(() => ({ data: [] }));
        const mediaRows: any[] = Array.isArray(igMedia?.data) ? igMedia.data : [];
        let currSum = 0;
        let priorSum = 0;
        let sawCurr = false;
        let sawPrior = false;
        for (const item of mediaRows) {
          const pubDate = normalizeDateKey(item?.timestamp);
          const likes = Number(item?.like_count || 0);
          const comments = Number(item?.comments_count || 0);
          const postEng = (Number.isFinite(likes) ? likes : 0) + (Number.isFinite(comments) ? comments : 0);
          if (pubDate && pubDate >= startDate && pubDate <= endDate) {
            sawCurr = true;
            currSum += postEng;
            addDaily(pubDate, { igEngagement: postEng });
          } else if (pubDate && pubDate >= priorStartDate && pubDate <= priorEndDate) {
            sawPrior = true;
            priorSum += postEng;
          }
        }
        if (sawCurr) engagement = Math.round(currSum);
        if (sawPrior && priorEngagement === null) priorEngagement = Math.round(priorSum);
      }

      const rawFollowers = Number(igProfile?.followers_count);
      const followers = Number.isFinite(rawFollowers) ? Math.round(rawFollowers) : null;
      const handle = igProfile?.username
        ? `@${String(igProfile.username).replace(/^@/, '')}`
        : params.instagramHandle || `IG ${igBusinessId}`;

      instagramSummary = {
        connected: true,
        accountId: igBusinessId,
        accountName: handle,
        reach,
        priorReach,
        reachDeltaPct: computePercentDelta(reach, priorReach),
        engagement,
        priorEngagement,
        engagementDeltaPct: computePercentDelta(engagement, priorEngagement),
        engagementRatePct: computeEngagementRatePct(engagement, reach),
        followers,
        netFollowerGrowth,
        newFollowers,
        unfollows: null,
        followerGrowthPct: computeFollowerGrowthPct(followers, netFollowerGrowth),
        error: null,
      };
    } catch (err: any) {
      if (isMetaSessionExpiredError(err)) {
        sawSessionExpired = true;
      } else if (isMetaPermissionError(err)) {
        missingPermissions.add('instagram_manage_insights');
      }
      const msg = sanitizeGraphError(err?.message || 'Instagram Insights unavailable.', tokensToScrub);
      instagramSummary = emptyAccountSummary(igBusinessId, params.instagramHandle || null, msg);
      notices.push(`Instagram Business: ${msg}`);
    }
  }

  const dailySeries: MetaAccountDailyPoint[] = Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, row]) => ({
      date,
      fbReach: Math.round(row.fbReach),
      igReach: Math.round(row.igReach),
      totalReach: Math.round(row.fbReach + row.igReach),
      fbEngagement: Math.round(row.fbEngagement),
      igEngagement: Math.round(row.igEngagement),
      totalEngagement: Math.round(row.fbEngagement + row.igEngagement),
      fbFollowerGrowth: Math.round(row.fbFollowerGrowth),
      igFollowerGrowth: Math.round(row.igFollowerGrowth),
      netFollowerGrowth: Math.round(row.fbFollowerGrowth + row.igFollowerGrowth),
    }));

  const totalReach = sumOptionalNumbers([facebookSummary.reach, instagramSummary.reach]);
  const totalPriorReach = sumOptionalNumbers([facebookSummary.priorReach, instagramSummary.priorReach]);
  const totalEngagement = sumOptionalNumbers([facebookSummary.engagement, instagramSummary.engagement]);
  const totalPriorEngagement = sumOptionalNumbers([
    facebookSummary.priorEngagement,
    instagramSummary.priorEngagement,
  ]);
  const totalFollowers = sumOptionalNumbers([facebookSummary.followers, instagramSummary.followers]);
  const totalNetFollowerGrowth = sumOptionalNumbers([
    facebookSummary.netFollowerGrowth,
    instagramSummary.netFollowerGrowth,
  ]);

  const anyConnected = facebookSummary.connected || instagramSummary.connected;
  const bothExpectedConnected =
    (!fbPageId || facebookSummary.connected) && (!igBusinessId || instagramSummary.connected);
  const missingPermList = sawSessionExpired && !anyConnected ? [] : Array.from(missingPermissions);

  let status: MetaAccountMetricsReport['status'];
  if (anyConnected && bothExpectedConnected && missingPermList.length === 0) {
    status = 'connected';
  } else if (anyConnected) {
    status = 'partial';
  } else if (sawSessionExpired) {
    status = 'oauth_required';
  } else if (missingPermList.length > 0) {
    status = 'permission_required';
  } else {
    status = 'error';
  }

  const noticeText =
    sawSessionExpired && !anyConnected
      ? 'Meta OAuth session expired because the Facebook user logged out. Click Re-authenticate OAuth to issue a long-lived token and persistent Page access token.'
      : notices.length > 0
        ? notices.join(' · ')
        : null;

  return {
    status,
    windowDays,
    startDate,
    endDate,
    fetchedAt,
    hasVaultToken: !sawSessionExpired || anyConnected,
    totals: {
      reach: totalReach,
      priorReach: totalPriorReach,
      reachDeltaPct: computePercentDelta(totalReach, totalPriorReach),
      engagement: totalEngagement,
      priorEngagement: totalPriorEngagement,
      engagementDeltaPct: computePercentDelta(totalEngagement, totalPriorEngagement),
      engagementRatePct: computeEngagementRatePct(totalEngagement, totalReach),
      followers: totalFollowers,
      netFollowerGrowth: totalNetFollowerGrowth,
      followerGrowthPct: computeFollowerGrowthPct(totalFollowers, totalNetFollowerGrowth),
    },
    facebook: facebookSummary,
    instagram: instagramSummary,
    dailySeries,
    missingPermissions: missingPermList,
    notice: noticeText,
  };
}

export interface DiscoveredMetaPageRecord {
  id: string;
  name: string;
  category: string | null;
  accessToken?: string | null;
  instagramBusinessAccount: {
    id: string;
    username: string | null;
    name: string | null;
  } | null;
}

export interface FetchAuthorizedMetaPagesResult {
  ok: boolean;
  httpStatus: number;
  code: 'OK' | 'META_SESSION_EXPIRED' | 'META_PAGES_ERROR';
  sessionExpired: boolean;
  tokenType: 'user_token' | 'page_access_token' | 'none';
  pages: DiscoveredMetaPageRecord[];
  notice: string | null;
  error: string | null;
}

function mapRawMetaPageRow(page: any, fallbackAccessToken?: string | null): DiscoveredMetaPageRecord {
  return {
    id: String(page?.id || ''),
    name: String(page?.name || 'Unnamed Page'),
    category: typeof page?.category === 'string' ? page.category : null,
    accessToken:
      typeof page?.access_token === 'string' && page.access_token.trim()
        ? page.access_token.trim()
        : fallbackAccessToken || null,
    instagramBusinessAccount: page?.instagram_business_account?.id
      ? {
          id: String(page.instagram_business_account.id),
          username: page.instagram_business_account.username
            ? String(page.instagram_business_account.username).replace(/^@/, '')
            : null,
          name: page.instagram_business_account.name
            ? String(page.instagram_business_account.name)
            : null,
        }
      : null,
  };
}

/**
 * Lists authorized Facebook Pages & paired Instagram Business accounts.
 * Gracefully handles BOTH User Access Tokens (`/me/accounts`) and Page-scoped
 * Access Tokens (where `/me/accounts` returns #100 `Tried accessing nonexisting field (accounts)`).
 */
export async function fetchAuthorizedMetaPages(params: {
  accessToken?: string | null;
  pageAccessToken?: string | null;
  linkedPageId?: string | null;
  graphVersion?: string;
  includePageAccessToken?: boolean;
  fetchImpl?: FetchLike;
}): Promise<FetchAuthorizedMetaPagesResult> {
  const fetcher = params.fetchImpl || fetch;
  const version = /^v\d+\.\d+$/.test(String(params.graphVersion || ''))
    ? String(params.graphVersion)
    : 'v21.0';
  const primaryToken = String(params.accessToken || '').trim();
  const vaultedPageToken = String(params.pageAccessToken || '').trim();
  const tokensToScrub = [primaryToken, vaultedPageToken];

  if (!primaryToken && !vaultedPageToken) {
    return {
      ok: true,
      httpStatus: 200,
      code: 'OK',
      sessionExpired: false,
      tokenType: 'none',
      pages: [],
      notice:
        'Authorize with Meta Business Login or configure META_ACCESS_TOKEN to list Facebook Pages and Instagram Business accounts.',
      error: null,
    };
  }

  const pageFields = params.includePageAccessToken
    ? 'id,name,category,access_token,instagram_business_account{id,username,name}'
    : 'id,name,category,instagram_business_account{id,username,name}';
  const singlePageFields = 'id,name,category,instagram_business_account{id,username,name}';

  const probeSinglePage = async (
    token: string,
    nodeId = 'me'
  ): Promise<{ ok: boolean; status: number; json: any }> => {
    const cleanNode =
      nodeId !== 'me' && META_NUMERIC_ID_RE.test(nodeId) ? encodeURIComponent(nodeId) : 'me';
    const url = `https://graph.facebook.com/${version}/${cleanNode}?fields=${singlePageFields}&access_token=${encodeURIComponent(token)}`;
    const res = await fetcher(url, { method: 'GET' });
    const json = await res.json().catch(() => ({}));
    return { ok: res.ok && !json?.error, status: res.status, json };
  };

  if (primaryToken) {
    const accountsUrl = `https://graph.facebook.com/${version}/me/accounts?fields=${pageFields}&access_token=${encodeURIComponent(primaryToken)}`;
    const accountsRes = await fetcher(accountsUrl, { method: 'GET' });
    const accountsJson: any = await accountsRes.json().catch(() => ({}));

    if (accountsRes.ok && !accountsJson?.error) {
      const rows = (Array.isArray(accountsJson?.data) ? accountsJson.data : [])
        .filter((p: any) => p?.id)
        .map((p: any) =>
          mapRawMetaPageRow(p, params.includePageAccessToken ? null : undefined)
        );
      if (rows.length > 0) {
        return {
          ok: true,
          httpStatus: 200,
          code: 'OK',
          sessionExpired: false,
          tokenType: 'user_token',
          pages: rows,
          notice: null,
          error: null,
        };
      }
      return {
        ok: true,
        httpStatus: 200,
        code: 'OK',
        sessionExpired: false,
        tokenType: 'user_token',
        pages: [],
        notice:
          'No Facebook Pages were returned for this Meta account. Re-authenticate with Meta OAuth and grant Page permissions.',
        error: null,
      };
    }

    const errCode = Number(accountsJson?.error?.code);
    const rawMsg = sanitizeGraphError(
      String(accountsJson?.error?.message || `Meta Graph API HTTP ${accountsRes.status}`),
      tokensToScrub
    );
    const isPageTokenRejection =
      errCode === 100 &&
      /nonexisting field \(accounts\)|node type \(Page\)/i.test(rawMsg);
    const isSessionExpired = isMetaSessionExpiredError({ code: errCode, message: rawMsg });

    if (isPageTokenRejection) {
      const pageProbe = await probeSinglePage(primaryToken, 'me');
      if (pageProbe.ok && pageProbe.json?.id) {
        return {
          ok: true,
          httpStatus: 200,
          code: 'OK',
          sessionExpired: false,
          tokenType: 'page_access_token',
          pages: [
            mapRawMetaPageRow(
              pageProbe.json,
              params.includePageAccessToken ? primaryToken : undefined
            ),
          ],
          notice:
            'Active Meta token is a Page Access Token scoped directly to this Page. Re-authenticate with Meta OAuth if you want to list or switch to additional Pages.',
          error: null,
        };
      }
    }

    if (isSessionExpired && vaultedPageToken && vaultedPageToken !== primaryToken) {
      const targetNode =
        params.linkedPageId && META_NUMERIC_ID_RE.test(params.linkedPageId)
          ? params.linkedPageId
          : 'me';
      const fallbackProbe = await probeSinglePage(vaultedPageToken, targetNode);
      if (fallbackProbe.ok && fallbackProbe.json?.id) {
        return {
          ok: true,
          httpStatus: 200,
          code: 'OK',
          sessionExpired: false,
          tokenType: 'page_access_token',
          pages: [
            mapRawMetaPageRow(
              fallbackProbe.json,
              params.includePageAccessToken ? vaultedPageToken : undefined
            ),
          ],
          notice:
            'Your user OAuth session expired, so the persistent vaulted Page Access Token is shown. Click Re-authenticate OAuth to list other Pages.',
          error: null,
        };
      }
    }

    return {
      ok: false,
      httpStatus: isSessionExpired ? 401 : accountsRes.status === 401 ? 401 : 400,
      code: isSessionExpired ? 'META_SESSION_EXPIRED' : 'META_PAGES_ERROR',
      sessionExpired: isSessionExpired,
      tokenType: 'user_token',
      pages: [],
      notice: null,
      error: isSessionExpired
        ? 'Your Meta OAuth session expired. Click Re-authenticate OAuth to issue a fresh persistent token.'
        : rawMsg || 'Meta Graph API could not list Facebook Pages.',
    };
  }

  // Only a vaulted Page Access Token is present
  const targetNode =
    params.linkedPageId && META_NUMERIC_ID_RE.test(params.linkedPageId)
      ? params.linkedPageId
      : 'me';
  const pageOnlyProbe = await probeSinglePage(vaultedPageToken, targetNode);
  if (pageOnlyProbe.ok && pageOnlyProbe.json?.id) {
    return {
      ok: true,
      httpStatus: 200,
      code: 'OK',
      sessionExpired: false,
      tokenType: 'page_access_token',
      pages: [
        mapRawMetaPageRow(
          pageOnlyProbe.json,
          params.includePageAccessToken ? vaultedPageToken : undefined
        ),
      ],
      notice:
        'Active Meta token is a Page Access Token scoped directly to this Page. Re-authenticate with Meta OAuth if you want to list or switch to additional Pages.',
      error: null,
    };
  }

  const fallbackErr = sanitizeGraphError(
    String(pageOnlyProbe.json?.error?.message || `Meta Graph API HTTP ${pageOnlyProbe.status}`),
    tokensToScrub
  );
  const expired = isMetaSessionExpiredError({
    code: pageOnlyProbe.json?.error?.code,
    message: fallbackErr,
  });
  return {
    ok: false,
    httpStatus: expired ? 401 : 400,
    code: expired ? 'META_SESSION_EXPIRED' : 'META_PAGES_ERROR',
    sessionExpired: expired,
    tokenType: 'page_access_token',
    pages: [],
    notice: null,
    error: fallbackErr,
  };
}

