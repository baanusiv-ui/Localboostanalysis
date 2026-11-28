import type {
  CampaignItem,
  ContentItem,
  ReviewItem,
  SocialPostSummaryItem,
  WorkspaceData,
} from './api';

export type HeatmapChannelKey = 'facebook' | 'instagram' | 'whatsapp' | 'google_business';
export type HeatmapChannelFilter = 'all' | HeatmapChannelKey;
export type HeatmapWindowKey = '7d' | '30d' | '90d' | 'all';
export type HeatmapMetricMode = 'interactions' | 'engagement';

export const HEATMAP_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export const HEATMAP_FULL_DAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export const HEATMAP_CHANNEL_META: Record<
  HeatmapChannelKey,
  { label: string; shortLabel: string; group: 'Meta' | 'Google'; color: string }
> = {
  facebook: { label: 'Facebook', shortLabel: 'FB', group: 'Meta', color: '#1877F2' },
  instagram: { label: 'Instagram', shortLabel: 'IG', group: 'Meta', color: '#C026D3' },
  whatsapp: { label: 'WhatsApp', shortLabel: 'WA', group: 'Meta', color: '#16A34A' },
  google_business: { label: 'Google Business', shortLabel: 'GBP', group: 'Google', color: '#2563EB' },
};

export interface ActivityHeatmapEvent {
  id: string;
  channel: HeatmapChannelKey;
  signalType: 'review' | 'comment' | 'message' | 'post';
  timestampIso: string;
  engagementWeight: number;
  label?: string;
}

export interface HeatmapSocialCommentInput {
  id?: number | string;
  platform?: string;
  commentedAt?: string;
  authorName?: string;
  sourceReviewId?: number | string | null;
  rating?: number | null;
  targetType?: string;
}

export interface HeatmapWhatsappMessageInput {
  id?: number | string;
  direction?: 'inbound' | 'outbound' | string;
  timestamp?: string;
  createdAt?: string;
  customerPhone?: string;
}

export interface HeatmapCellDatum {
  dayIndex: number; // 0 = Mon .. 6 = Sun
  dayLabel: string;
  fullDayLabel: string;
  hour: number; // 0..23
  hourLabel: string;
  hourRangeLabel: string;
  interactions: number;
  engagementScore: number;
  value: number; // Active metric value based on metricMode
  byChannel: Record<HeatmapChannelKey, number>;
  bySignal: {
    review: number;
    comment: number;
    message: number;
    post: number;
  };
}

export interface HeatmapMatrixResult {
  cells: HeatmapCellDatum[];
  maxCellValue: number;
  totalInteractions: number;
  totalEngagementScore: number;
  totalActiveValue: number;
  activeSlotCount: number;
  hourlyTotals: number[]; // length 24
  dailyTotals: number[]; // length 7
  channelTotals: Record<HeatmapChannelKey, number>;
  peakCell: HeatmapCellDatum | null;
  busiestDay: {
    dayIndex: number;
    dayLabel: string;
    fullDayLabel: string;
    value: number;
    sharePct: number;
  } | null;
  topChannel: {
    channel: HeatmapChannelKey;
    label: string;
    value: number;
    sharePct: number;
  } | null;
  quietestBusinessSlot: HeatmapCellDatum | null;
  windowLabel: string;
}

const IST_DAY_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata',
  weekday: 'short',
});

const IST_HOUR_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  hour12: false,
});

const WEEKDAY_TO_INDEX: Record<string, number> = {
  Mon: 0,
  Tue: 1,
  Wed: 2,
  Thu: 3,
  Fri: 4,
  Sat: 5,
  Sun: 6,
};

export function formatHourShort(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  if (h === 0) return '12a';
  if (h < 12) return `${h}a`;
  if (h === 12) return '12p';
  return `${h - 12}p`;
}

export function formatHourRangeIst(hour: number): string {
  const start = ((hour % 24) + 24) % 24;
  const end = (start + 1) % 24;
  const fmt = (h: number) => {
    if (h === 0) return '12:00 AM';
    if (h < 12) return `${h}:00 AM`;
    if (h === 12) return '12:00 PM';
    return `${h - 12}:00 PM`;
  };
  return `${fmt(start)} – ${fmt(end)} IST`;
}

export function extractIstWeekdayAndHour(
  rawTimestamp: string | null | undefined
): { dayIndex: number; hour: number; timestampMs: number } | null {
  if (!rawTimestamp || typeof rawTimestamp !== 'string') return null;
  const trimmed = rawTimestamp.trim();
  if (!trimmed) return null;

  // Date-only strings like "2026-11-24" have no hour precision; anchor to 12:00 IST so the weekday is exact.
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? `${trimmed}T12:00:00+05:30`
    : trimmed;

  const parsedMs = Date.parse(normalized);
  if (!Number.isFinite(parsedMs)) return null;

  const date = new Date(parsedMs);
  const weekdayStr = IST_DAY_FORMATTER.format(date).slice(0, 3);
  const dayIndex = WEEKDAY_TO_INDEX[weekdayStr];
  if (dayIndex === undefined) return null;

  const rawHour = Number(IST_HOUR_FORMATTER.format(date));
  const hour = Number.isFinite(rawHour) ? rawHour % 24 : 12;

  return { dayIndex, hour, timestampMs: parsedMs };
}

export function normalizePlatformToHeatmapChannel(
  rawPlatform: string | null | undefined
): HeatmapChannelKey | null {
  const p = String(rawPlatform || '').trim().toLowerCase();
  if (!p) return null;
  if (p.includes('instagram') || p === 'ig') return 'instagram';
  if (p.includes('facebook') || p === 'fb' || p === 'meta') return 'facebook';
  if (p.includes('whatsapp') || p === 'wa') return 'whatsapp';
  if (p.includes('google') || p.includes('gbp') || p.includes('gmb') || p.includes('maps')) {
    return 'google_business';
  }
  return null;
}

function pickBestTimestamp(...candidates: Array<string | null | undefined>): string | null {
  // Prefer ISO strings with explicit time component before date-only fallbacks
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim() && c.includes('T') && Number.isFinite(Date.parse(c.trim()))) {
      return c.trim();
    }
  }
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim() && extractIstWeekdayAndHour(c.trim())) {
      return c.trim();
    }
  }
  return null;
}

export interface CollectActivityEventsInput {
  reviews?: ReviewItem[];
  contentItems?: ContentItem[];
  campaigns?: CampaignItem[];
  socialPosts?: SocialPostSummaryItem[];
  socialComments?: HeatmapSocialCommentInput[];
  whatsappMessages?: HeatmapWhatsappMessageInput[];
}

export function collectActivityHeatmapEvents(
  input: CollectActivityEventsInput
): ActivityHeatmapEvent[] {
  const events: ActivityHeatmapEvent[] = [];
  const seenKeys = new Set<string>();
  const seenReviewIds = new Set<string>();

  const pushUnique = (dedupeKey: string, evt: ActivityHeatmapEvent) => {
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);
    events.push(evt);
  };

  // 1. Synced Social Comments & Reviews (highest timestamp fidelity from Meta/Google APIs)
  for (const c of input.socialComments || []) {
    const channel = normalizePlatformToHeatmapChannel(c.platform);
    const ts = pickBestTimestamp(c.commentedAt);
    if (!channel || !ts) continue;

    if (c.sourceReviewId !== undefined && c.sourceReviewId !== null) {
      seenReviewIds.add(String(c.sourceReviewId));
    }

    const isReview = c.targetType === 'review' || channel === 'google_business';
    const dedupeKey = `sc:${channel}:${String(c.id ?? '')}:${ts.slice(0, 16)}:${String(c.authorName || '').toLowerCase()}`;
    pushUnique(dedupeKey, {
      id: `sc-${c.id ?? events.length}`,
      channel,
      signalType: isReview ? 'review' : 'comment',
      timestampIso: ts,
      engagementWeight: isReview ? 3 : 2,
      label: c.authorName || undefined,
    });
  }

  // 2. Workspace Reviews (Google Business, Facebook, Instagram) — deduplicated against socialComments
  for (const r of input.reviews || []) {
    if (seenReviewIds.has(String(r.id))) continue;
    const channel = normalizePlatformToHeatmapChannel(r.source) || 'google_business';
    const ts = pickBestTimestamp(r.createdAt, r.updatedAt, r.reviewDate, r.publishedAt);
    if (!ts) continue;

    const dedupeKey = `rev:${channel}:${r.sourceReviewId || r.id}`;
    pushUnique(dedupeKey, {
      id: `rev-${r.id}`,
      channel,
      signalType: r.feedbackKind === 'comment' || r.feedbackKind === 'mention' ? 'comment' : 'review',
      timestampIso: ts,
      engagementWeight: 3,
      label: r.authorName || undefined,
    });
  }

  // 3. Synced Social Posts (Facebook, Instagram, Google Business) with real engagement counts
  const syncedContentItemIds = new Set<number>();
  for (const post of input.socialPosts || []) {
    const channel = normalizePlatformToHeatmapChannel(post.platform);
    const ts = pickBestTimestamp(post.publishedAt);
    if (!channel || !ts) continue;

    const extMatch = /^localboost_content_(\d+)$/.exec(String(post.externalPostId || ''));
    if (extMatch) {
      syncedContentItemIds.add(Number(extMatch[1]));
    }

    const m = post.latestMetrics;
    const explicitEngagement =
      typeof m?.engagement === 'number' && Number.isFinite(m.engagement) && m.engagement > 0
        ? m.engagement
        : (Number(m?.likes || 0) +
            Number(m?.comments || 0) +
            Number(m?.shares || 0) +
            Number(m?.saves || 0));

    const weight = Math.max(1, Math.round(explicitEngagement > 0 ? explicitEngagement : 2));
    pushUnique(`sp:${channel}:${post.externalPostId || post.id}`, {
      id: `sp-${post.id}`,
      channel,
      signalType: 'post',
      timestampIso: ts,
      engagementWeight: weight,
      label: post.caption ? post.caption.slice(0, 60) : undefined,
    });
  }

  // 4. Published Workspace Content Items (for channels not yet represented in socialPosts)
  for (const item of input.contentItems || []) {
    if (syncedContentItemIds.has(item.id)) continue;
    if (item.approvalStatus !== 'published' && item.approvalStatus !== 'approved') continue;
    const channel = normalizePlatformToHeatmapChannel(item.platform);
    const ts = pickBestTimestamp(item.publishedAt, item.approvedAt, item.updatedAt);
    if (!channel || !ts) continue;

    pushUnique(`ci:${channel}:${item.id}`, {
      id: `ci-${item.id}`,
      channel,
      signalType: 'post',
      timestampIso: ts,
      engagementWeight: item.approvalStatus === 'published' ? 2 : 1,
      label: item.title || undefined,
    });
  }

  // 5. WhatsApp Cloud API Customer Messages (Meta Channel)
  for (const msg of input.whatsappMessages || []) {
    const ts = pickBestTimestamp(msg.timestamp, msg.createdAt);
    if (!ts) continue;
    const isInbound = String(msg.direction || '').toLowerCase() !== 'outbound';
    pushUnique(`wa:${String(msg.id ?? '')}:${ts}:${msg.customerPhone || ''}`, {
      id: `wa-${msg.id ?? events.length}`,
      channel: 'whatsapp',
      signalType: 'message',
      timestampIso: ts,
      engagementWeight: isInbound ? 3 : 1,
      label: msg.customerPhone || undefined,
    });
  }

  return events;
}

export function buildActivityHeatmapMatrix(params: {
  events: ActivityHeatmapEvent[];
  channelFilter: HeatmapChannelFilter;
  windowKey: HeatmapWindowKey;
  metricMode: HeatmapMetricMode;
  nowMs?: number;
}): HeatmapMatrixResult {
  const nowMs = params.nowMs ?? Date.now();
  const windowDays =
    params.windowKey === '7d'
      ? 7
      : params.windowKey === '30d'
        ? 30
        : params.windowKey === '90d'
          ? 90
          : null;
  const cutoffMs = windowDays !== null ? nowMs - windowDays * 24 * 60 * 60 * 1000 : null;

  // Initialize 7 days x 24 hours grid (168 slots)
  const cells: HeatmapCellDatum[] = [];
  for (let dayIndex = 0; dayIndex < 7; dayIndex++) {
    for (let hour = 0; hour < 24; hour++) {
      cells.push({
        dayIndex,
        dayLabel: HEATMAP_DAYS[dayIndex],
        fullDayLabel: HEATMAP_FULL_DAYS[dayIndex],
        hour,
        hourLabel: formatHourShort(hour),
        hourRangeLabel: formatHourRangeIst(hour),
        interactions: 0,
        engagementScore: 0,
        value: 0,
        byChannel: {
          facebook: 0,
          instagram: 0,
          whatsapp: 0,
          google_business: 0,
        },
        bySignal: {
          review: 0,
          comment: 0,
          message: 0,
          post: 0,
        },
      });
    }
  }

  const channelTotals: Record<HeatmapChannelKey, number> = {
    facebook: 0,
    instagram: 0,
    whatsapp: 0,
    google_business: 0,
  };

  for (const evt of params.events) {
    const parsed = extractIstWeekdayAndHour(evt.timestampIso);
    if (!parsed) continue;
    if (cutoffMs !== null && parsed.timestampMs < cutoffMs) continue;

    const weight = params.metricMode === 'engagement' ? Math.max(1, evt.engagementWeight) : 1;
    channelTotals[evt.channel] += weight;

    if (params.channelFilter !== 'all' && evt.channel !== params.channelFilter) {
      continue;
    }

    const idx = parsed.dayIndex * 24 + parsed.hour;
    const cell = cells[idx];
    if (!cell) continue;

    cell.interactions += 1;
    cell.engagementScore += Math.max(1, evt.engagementWeight);
    cell.byChannel[evt.channel] += weight;
    cell.bySignal[evt.signalType] += 1;
  }

  const hourlyTotals = new Array<number>(24).fill(0);
  const dailyTotals = new Array<number>(7).fill(0);

  let maxCellValue = 0;
  let totalInteractions = 0;
  let totalEngagementScore = 0;
  let totalActiveValue = 0;
  let activeSlotCount = 0;
  let peakCell: HeatmapCellDatum | null = null;

  for (const cell of cells) {
    cell.value =
      params.metricMode === 'engagement' ? cell.engagementScore : cell.interactions;
    totalInteractions += cell.interactions;
    totalEngagementScore += cell.engagementScore;
    totalActiveValue += cell.value;

    if (cell.value > 0) {
      activeSlotCount += 1;
      hourlyTotals[cell.hour] += cell.value;
      dailyTotals[cell.dayIndex] += cell.value;
      if (cell.value > maxCellValue) {
        maxCellValue = cell.value;
        peakCell = cell;
      }
    }
  }

  // Busiest day
  let busiestDay: HeatmapMatrixResult['busiestDay'] = null;
  if (totalActiveValue > 0) {
    let bestDayIdx = 0;
    for (let d = 1; d < 7; d++) {
      if (dailyTotals[d] > dailyTotals[bestDayIdx]) bestDayIdx = d;
    }
    if (dailyTotals[bestDayIdx] > 0) {
      busiestDay = {
        dayIndex: bestDayIdx,
        dayLabel: HEATMAP_DAYS[bestDayIdx],
        fullDayLabel: HEATMAP_FULL_DAYS[bestDayIdx],
        value: dailyTotals[bestDayIdx],
        sharePct: Math.round((dailyTotals[bestDayIdx] / totalActiveValue) * 100),
      };
    }
  }

  // Top active channel across all channels in window
  const allChannelsSum =
    channelTotals.facebook +
    channelTotals.instagram +
    channelTotals.whatsapp +
    channelTotals.google_business;

  let topChannel: HeatmapMatrixResult['topChannel'] = null;
  if (allChannelsSum > 0) {
    const sorted = (Object.keys(channelTotals) as HeatmapChannelKey[]).sort(
      (a, b) => channelTotals[b] - channelTotals[a]
    );
    const best = sorted[0];
    if (channelTotals[best] > 0) {
      topChannel = {
        channel: best,
        label: HEATMAP_CHANNEL_META[best].label,
        value: channelTotals[best],
        sharePct: Math.round((channelTotals[best] / allChannelsSum) * 100),
      };
    }
  }

  // Quietest daytime operating slot (6 AM – 10 PM IST) with minimum non-zero or zero activity
  let quietestBusinessSlot: HeatmapCellDatum | null = null;
  if (totalActiveValue > 0) {
    const operatingSlots = cells.filter((c) => c.hour >= 6 && c.hour <= 22);
    const nonZero = operatingSlots.filter((c) => c.value > 0);
    const pool = nonZero.length > 0 ? nonZero : operatingSlots;
    quietestBusinessSlot = pool.reduce(
      (min, cur) => (cur.value < min.value ? cur : min),
      pool[0]
    );
  }

  const windowLabel =
    params.windowKey === '7d'
      ? 'Last 7 days'
      : params.windowKey === '30d'
        ? 'Last 30 days'
        : params.windowKey === '90d'
          ? 'Last 90 days'
          : 'All time';

  return {
    cells,
    maxCellValue,
    totalInteractions,
    totalEngagementScore,
    totalActiveValue,
    activeSlotCount,
    hourlyTotals,
    dailyTotals,
    channelTotals,
    peakCell,
    busiestDay,
    topChannel,
    quietestBusinessSlot,
    windowLabel,
  };
}

export function collectWorkspaceBaseEvents(workspace: WorkspaceData): ActivityHeatmapEvent[] {
  return collectActivityHeatmapEvents({
    reviews: workspace.reviews || [],
    contentItems: workspace.contentItems || [],
    campaigns: workspace.campaigns || [],
  });
}
