/**
 * Browser-safe WhatsApp types, sentiment classifier, and analytics formatters.
 * Strictly free of Node built-ins or server-only SDKs so React views never bundle server secrets or firebase-admin.
 */

export const WHATSAPP_SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

export function normalizePhoneDigits(raw: unknown): string {
  return String(raw ?? '').replace(/[^0-9]/g, '');
}

export type WhatsappDirection = 'inbound' | 'outbound';
export type WhatsappMessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'document'
  | 'location'
  | 'interactive'
  | 'template';
export type WhatsappDeliveryMode =
  | 'meta_cloud_api'
  | 'inbox_sandbox'
  | 'meta_webhook'
  | 'simulated_inbound';
export type WhatsappMessageStatus =
  | 'received'
  | 'sent'
  | 'sandbox_queued'
  | 'delivered'
  | 'read'
  | 'failed';

export type WhatsappIntentType =
  | 'complaint'
  | 'enquiry'
  | 'order'
  | 'feedback'
  | 'menu_enquiry'
  | 'reservation'
  | 'general';

export interface WhatsappMediaMetadata {
  mediaId?: string | null;
  mimeType?: string | null;
  sha256?: string | null;
  filename?: string | null;
  caption?: string | null;
  mediaUrl?: string | null;
  voice?: boolean;
  latitude?: number | null;
  longitude?: number | null;
  locationName?: string | null;
  locationAddress?: string | null;
  interactiveType?: string | null;
  interactiveId?: string | null;
  interactiveTitle?: string | null;
}

export interface WhatsappAiSuggestion {
  intent: WhatsappIntentType;
  sentiment: 'positive' | 'neutral' | 'negative';
  urgency: 'low' | 'medium' | 'high';
  escalateToHuman: boolean;
  escalationReason?: string | null;
  replyTamil: string;
  replyEnglish: string;
  provider?: string;
  model?: string;
  source: 'ai_provider' | 'deterministic_fallback';
  approvalStatus: 'pending_approval' | 'approved_sent' | 'dismissed' | 'auto_sent';
  generatedAt: string;
  approvedAt?: string | null;
}

export interface WhatsappMessageRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  customerPhone: string;
  customerName: string;
  waId?: string | null;
  direction: WhatsappDirection;
  messageType: WhatsappMessageType;
  body: string;
  wamid: string | null;
  deliveryMode: WhatsappDeliveryMode;
  status: WhatsappMessageStatus;
  statusError?: string | null;
  statusUpdatedAt?: string | null;
  mediaMetadata?: WhatsappMediaMetadata | null;
  readByOperator?: boolean;
  customerId?: number | null;
  aiSuggestion?: WhatsappAiSuggestion | null;
  intent?: WhatsappIntentType | null;
  escalated?: boolean;
  repliedAt?: string | null;
  idempotencyKey?: string | null;
  createdAt: string;
}

export type WhatsappAutoReplyCategory =
  | 'reservations'
  | 'hours_location'
  | 'menu_specials'
  | 'takeaway_delivery'
  | 'catering'
  | 'support'
  | 'custom';

export type WhatsappAutoReplyMatchType = 'keywords' | 'contains_all' | 'exact' | 'fallback';

export interface WhatsappAutoReplyRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  title: string;
  category: WhatsappAutoReplyCategory;
  matchType: WhatsappAutoReplyMatchType;
  keywords: string[];
  replyBody: string;
  language: 'en' | 'ta' | 'bilingual';
  priority: number;
  active: boolean;
  requireManualReview: boolean;
  triggerCount: number;
  lastTriggeredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WhatsappAutoReplyTriggerEvent {
  id: string | number;
  ruleId: number | null;
  ruleTitle: string;
  category: WhatsappAutoReplyCategory | 'general';
  customerPhone: string;
  customerName: string;
  deliveryMode: 'meta_cloud_api' | 'inbox_sandbox' | string;
  timestamp: string;
}

export interface WhatsappAutoReplyAnalytics {
  restaurantId: number;
  engineEnabled: boolean;
  totalTriggers: number;
  activeRulesCount: number;
  totalRulesCount: number;
  inboundMessagesCount: number;
  triggersPerRule: Array<{
    ruleId: number;
    ruleTitle: string;
    category: WhatsappAutoReplyCategory;
    categoryLabel: string;
    triggerCount: number;
    active: boolean;
    lastTriggeredAt: string | null;
  }>;
  commonTopics: Array<{
    category: string;
    topic: string;
    inboundCount: number;
    triggeredCount: number;
  }>;
  dailyVolume: Array<{
    date: string;
    label: string;
    triggeredCount: number;
    inboundCount: number;
  }>;
  recentTriggers: WhatsappAutoReplyTriggerEvent[];
  generatedAt: string;
}

const TOPIC_DISPLAY_LABELS: Record<string, string> = {
  reservations: 'Table Reservations',
  hours_location: 'Hours & Location',
  menu_specials: 'Menu & Specials',
  takeaway_delivery: 'Takeaway & Orders',
  catering: 'Catering & Events',
  support: 'Guest Support',
  custom: 'Custom Rules',
  general: 'General Inquiry',
};

const TOPIC_KEYWORD_FALLBACKS: Array<{
  category: WhatsappAutoReplyCategory;
  keywords: string[];
}> = [
  {
    category: 'reservations',
    keywords: ['table', 'book', 'booking', 'reserve', 'reservation', 'seat', 'guests', 'முன்பதிவு'],
  },
  {
    category: 'hours_location',
    keywords: ['hours', 'open', 'timing', 'close', 'location', 'address', 'directions', 'where', 'நேரம்', 'முகவரி'],
  },
  {
    category: 'menu_specials',
    keywords: ['menu', 'special', 'specials', 'dish', 'biryani', 'price', 'today', 'coffee', 'மெனு', 'சிறப்பு'],
  },
  {
    category: 'takeaway_delivery',
    keywords: ['takeaway', 'pickup', 'parcel', 'delivery', 'order', 'ready', 'பார்சல்'],
  },
  {
    category: 'catering',
    keywords: ['catering', 'event', 'party', 'wedding', 'bulk', 'function', 'விழா'],
  },
  {
    category: 'support',
    keywords: ['feedback', 'complaint', 'help', 'issue', 'support', 'refund', 'wait'],
  },
];

export function classifyWhatsappInquiryTopic(
  body: string,
  rules: WhatsappAutoReplyRecord[] = []
): { category: string; topic: string } {
  const normalized = String(body || '').trim().toLowerCase();
  if (!normalized) {
    return { category: 'general', topic: TOPIC_DISPLAY_LABELS.general };
  }

  const sortedRules = [...rules].sort((a, b) => a.priority - b.priority || a.id - b.id);
  for (const rule of sortedRules) {
    if (rule.matchType === 'fallback') continue;
    const kws = (rule.keywords || []).map((k) => k.trim().toLowerCase()).filter(Boolean);
    if (kws.some((k) => normalized.includes(k))) {
      return {
        category: rule.category,
        topic: TOPIC_DISPLAY_LABELS[rule.category] || rule.title || 'Custom Rules',
      };
    }
  }

  for (const bucket of TOPIC_KEYWORD_FALLBACKS) {
    if (bucket.keywords.some((k) => normalized.includes(k))) {
      return {
        category: bucket.category,
        topic: TOPIC_DISPLAY_LABELS[bucket.category],
      };
    }
  }

  return { category: 'general', topic: TOPIC_DISPLAY_LABELS.general };
}

export function buildWhatsappAutoReplyAnalytics(params: {
  restaurantId: number;
  engineEnabled: boolean;
  rules: WhatsappAutoReplyRecord[];
  messages: WhatsappMessageRecord[];
  triggerAuditLogs: Array<{
    id: string | number;
    entityId?: string;
    metadata?: Record<string, any>;
    createdAt: string;
  }>;
  days?: number;
  nowMs?: number;
}): WhatsappAutoReplyAnalytics {
  const nowMs = params.nowMs ?? Date.now();
  const windowDays = Math.max(7, Math.min(30, Math.round(params.days || 14)));
  const cleanMessages = params.messages.filter((m) => {
    const wamid = String(m?.wamid || '');
    return !(
      m?.deliveryMode === 'simulated_inbound' ||
      m?.customerName === 'Automated Probe' ||
      wamid.startsWith('wamid.probe_') ||
      wamid.startsWith('wamid.sim_')
    );
  });

  const triggersPerRule = [...params.rules]
    .map((r) => ({
      ruleId: Number(r.id),
      ruleTitle: String(r.title || `Rule #${r.id}`),
      category: r.category,
      categoryLabel: TOPIC_DISPLAY_LABELS[r.category] || r.category,
      triggerCount: Math.max(0, Number(r.triggerCount || 0)),
      active: Boolean(r.active),
      lastTriggeredAt: r.lastTriggeredAt || null,
    }))
    .sort((a, b) => b.triggerCount - a.triggerCount || a.ruleId - b.ruleId);

  const ruleCountSum = triggersPerRule.reduce((acc, r) => acc + r.triggerCount, 0);

  const ruleMap = new Map<number, WhatsappAutoReplyRecord>();
  for (const r of params.rules) ruleMap.set(Number(r.id), r);

  const triggerEvents: WhatsappAutoReplyTriggerEvent[] = [];
  const loggedMsgIds = new Set<string>();

  for (const log of params.triggerAuditLogs) {
    const meta = (log.metadata || {}) as Record<string, any>;
    const rId = meta.ruleId !== undefined ? Number(meta.ruleId) : Number(log.entityId || 0);
    const matchedRule = Number.isFinite(rId) && rId > 0 ? ruleMap.get(rId) : undefined;
    const wamid = meta.wamid ? String(meta.wamid) : '';
    if (wamid) loggedMsgIds.add(wamid);
    triggerEvents.push({
      id: `audit-${log.id}`,
      ruleId: Number.isFinite(rId) && rId > 0 ? rId : null,
      ruleTitle: String(meta.ruleTitle || matchedRule?.title || 'Automated Response'),
      category: (meta.category || matchedRule?.category || 'custom') as WhatsappAutoReplyCategory,
      customerPhone: String(meta.customerPhone || ''),
      customerName: String(meta.customerName || 'Guest'),
      deliveryMode: String(meta.deliveryMode || 'inbox_sandbox'),
      timestamp: String(log.createdAt || new Date(nowMs).toISOString()),
    });
  }

  const autoMessages = cleanMessages.filter(
    (m) => m.direction === 'outbound' && String(m.wamid || '').startsWith('wamid.auto_')
  );
  for (const msg of autoMessages) {
    if (msg.wamid && loggedMsgIds.has(msg.wamid)) continue;
    const msgTime = new Date(msg.createdAt).getTime();
    const precedingInbound = cleanMessages
      .filter(
        (inMsg) =>
          inMsg.direction === 'inbound' &&
          inMsg.customerPhone === msg.customerPhone &&
          new Date(inMsg.createdAt).getTime() <= msgTime
      )
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
    const inferredTopic = precedingInbound
      ? classifyWhatsappInquiryTopic(precedingInbound.body, params.rules)
      : { category: 'custom', topic: 'Automated Reply' };
    const matchedRule = params.rules.find((r) => r.category === inferredTopic.category);
    triggerEvents.push({
      id: `msg-${msg.id}`,
      ruleId: matchedRule ? Number(matchedRule.id) : null,
      ruleTitle: matchedRule?.title || inferredTopic.topic,
      category: (matchedRule?.category || inferredTopic.category || 'custom') as WhatsappAutoReplyCategory,
      customerPhone: msg.customerPhone,
      customerName: msg.customerName,
      deliveryMode: msg.deliveryMode,
      timestamp: msg.createdAt,
    });
  }

  triggerEvents.sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  const topicBuckets = new Map<
    string,
    { category: string; topic: string; inboundCount: number; triggeredCount: number }
  >();
  const ensureTopicBucket = (category: string, topic: string) => {
    const existing = topicBuckets.get(category);
    if (existing) return existing;
    const created = { category, topic, inboundCount: 0, triggeredCount: 0 };
    topicBuckets.set(category, created);
    return created;
  };

  const inboundMessages = cleanMessages.filter((m) => m.direction === 'inbound');
  for (const inMsg of inboundMessages) {
    const { category, topic } = classifyWhatsappInquiryTopic(inMsg.body, params.rules);
    ensureTopicBucket(category, topic).inboundCount += 1;
  }

  for (const rule of triggersPerRule) {
    if (rule.triggerCount > 0) {
      const b = ensureTopicBucket(
        rule.category,
        TOPIC_DISPLAY_LABELS[rule.category] || rule.categoryLabel
      );
      b.triggeredCount += rule.triggerCount;
    }
  }

  const commonTopics = Array.from(topicBuckets.values()).sort(
    (a, b) =>
      b.inboundCount + b.triggeredCount - (a.inboundCount + a.triggeredCount) ||
      b.triggeredCount - a.triggeredCount
  );

  const dayMap = new Map<
    string,
    { date: string; label: string; triggeredCount: number; inboundCount: number }
  >();
  for (let i = windowDays - 1; i >= 0; i -= 1) {
    const d = new Date(nowMs - i * 86_400_000);
    const isoDate = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
    dayMap.set(isoDate, { date: isoDate, label, triggeredCount: 0, inboundCount: 0 });
  }

  for (const ev of triggerEvents) {
    const dayKey = String(ev.timestamp || '').slice(0, 10);
    const bucket = dayMap.get(dayKey);
    if (bucket) bucket.triggeredCount += 1;
  }
  for (const inMsg of inboundMessages) {
    const dayKey = String(inMsg.createdAt || '').slice(0, 10);
    const bucket = dayMap.get(dayKey);
    if (bucket) bucket.inboundCount += 1;
  }

  const dailyVolume = Array.from(dayMap.values());
  const totalTriggers = Math.max(ruleCountSum, triggerEvents.length);

  return {
    restaurantId: params.restaurantId,
    engineEnabled: params.engineEnabled,
    totalTriggers,
    activeRulesCount: params.rules.filter((r) => r.active).length,
    totalRulesCount: params.rules.length,
    inboundMessagesCount: inboundMessages.length,
    triggersPerRule,
    commonTopics,
    dailyVolume,
    recentTriggers: triggerEvents.slice(0, 5),
    generatedAt: new Date(nowMs).toISOString(),
  };
}

export type WhatsappSentimentLabel = 'positive' | 'neutral' | 'negative';

const WHATSAPP_NEGATIVE_SENTIMENT_RE =
  /(complain|worst|bad|cold food|stale|rude|refund|spoiled|hair|dirty|wrong order|missing item|overcharg|disgust|horrible|unacceptable|terrible|late delivery|delayed|cheat|mosam|kevalam|sari illa|pugar|மோசம்|தாமதம்|புகார்|சரி இல்ல)/i;
const WHATSAPP_POSITIVE_SENTIMENT_RE =
  /(feedback|review|delicious|amazing|tasty|loved|superb|awesome|good food|great|excellent|wonderful|thank you|thanks|nandri|super|arumai|nalla|நன்றி|சூப்பர்|அருமை|நல்லா|சுவை)/i;

export function classifyWhatsappMessageSentiment(
  body: string,
  existingSentiment?: string | null
): WhatsappSentimentLabel {
  const normalizedExisting = String(existingSentiment || '').trim().toLowerCase();
  if (
    normalizedExisting === 'positive' ||
    normalizedExisting === 'neutral' ||
    normalizedExisting === 'negative'
  ) {
    return normalizedExisting;
  }

  const text = String(body || '').trim();
  if (!text) return 'neutral';
  if (WHATSAPP_NEGATIVE_SENTIMENT_RE.test(text)) return 'negative';
  if (WHATSAPP_POSITIVE_SENTIMENT_RE.test(text)) return 'positive';
  return 'neutral';
}

export interface WhatsappInboxDailyMetricPoint {
  date: string;
  label: string;
  inboundCount: number;
  outboundCount: number;
  triggeredCount: number;
  totalVolume: number;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  sentimentScore: number | null;
  avgResponseMinutes: number | null;
  medianResponseMinutes: number | null;
  repliedCount: number;
  withinSlaCount: number;
}

export interface WhatsappResponseTimeBucket {
  id: string;
  label: string;
  count: number;
  sharePct: number;
}

export interface WhatsappInboxChartMetrics {
  restaurantId: number;
  windowDays: number;
  dailySeries: WhatsappInboxDailyMetricPoint[];
  volumeSummary: {
    totalVolume: number;
    totalInbound: number;
    totalOutbound: number;
    totalTriggered: number;
    avgDailyVolume: number;
    peakDay: {
      date: string;
      label: string;
      totalVolume: number;
      inboundCount: number;
      outboundCount: number;
    } | null;
  };
  sentimentSummary: {
    positiveCount: number;
    neutralCount: number;
    negativeCount: number;
    totalScored: number;
    positivePct: number | null;
    neutralPct: number | null;
    negativePct: number | null;
    avgSentimentScore: number | null;
  };
  responseTimeSummary: {
    avgMinutes: number | null;
    medianMinutes: number | null;
    fastestMinutes: number | null;
    p90Minutes: number | null;
    repliedCount: number;
    totalInboundInWindow: number;
    responseRatePct: number | null;
    slaWithin15mPct: number | null;
  };
  responseTimeBuckets: WhatsappResponseTimeBucket[];
  generatedAt: string;
}

function computePercentile(sortedValues: number[], percentile: number): number | null {
  if (sortedValues.length === 0) return null;
  const idx = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.ceil((percentile / 100) * sortedValues.length) - 1)
  );
  return Math.round(sortedValues[idx] * 10) / 10;
}

function computeMedian(sortedValues: number[]): number | null {
  if (sortedValues.length === 0) return null;
  const mid = Math.floor(sortedValues.length / 2);
  const value =
    sortedValues.length % 2 === 0
      ? (sortedValues[mid - 1] + sortedValues[mid]) / 2
      : sortedValues[mid];
  return Math.round(value * 10) / 10;
}

export function buildWhatsappInboxChartMetrics(params: {
  restaurantId: number;
  messages: WhatsappMessageRecord[];
  rules?: WhatsappAutoReplyRecord[];
  triggerAuditLogs?: Array<{
    id: string | number;
    entityId?: string;
    metadata?: Record<string, any>;
    createdAt: string;
  }>;
  days?: number;
  nowMs?: number;
}): WhatsappInboxChartMetrics {
  const nowMs = params.nowMs ?? Date.now();
  const windowDays = Math.max(7, Math.min(30, Math.round(params.days || 14)));

  const cleanMessages = (params.messages || []).filter((m) => {
    const wamid = String(m?.wamid || '');
    return !(
      m?.deliveryMode === 'simulated_inbound' ||
      m?.customerName === 'Automated Probe' ||
      wamid.startsWith('wamid.probe_') ||
      wamid.startsWith('wamid.sim_')
    );
  });

  const baseAnalytics = buildWhatsappAutoReplyAnalytics({
    restaurantId: params.restaurantId,
    engineEnabled: true,
    rules: params.rules || [],
    messages: cleanMessages,
    triggerAuditLogs: params.triggerAuditLogs || [],
    days: windowDays,
    nowMs,
  });

  interface MutableDayBucket {
    date: string;
    label: string;
    inboundCount: number;
    outboundCount: number;
    triggeredCount: number;
    positiveCount: number;
    neutralCount: number;
    negativeCount: number;
    responseMinutes: number[];
  }

  const dayMap = new Map<string, MutableDayBucket>();
  for (const day of baseAnalytics.dailyVolume) {
    dayMap.set(day.date, {
      date: day.date,
      label: day.label,
      inboundCount: day.inboundCount,
      outboundCount: 0,
      triggeredCount: day.triggeredCount,
      positiveCount: 0,
      neutralCount: 0,
      negativeCount: 0,
      responseMinutes: [],
    });
  }

  const byPhone = new Map<string, WhatsappMessageRecord[]>();
  for (const msg of cleanMessages) {
    const dayKey = String(msg.createdAt || '').slice(0, 10);
    const bucket = dayMap.get(dayKey);

    if (msg.direction === 'outbound' && bucket) {
      bucket.outboundCount += 1;
    }

    if (msg.direction === 'inbound' && bucket) {
      const sentiment = classifyWhatsappMessageSentiment(
        msg.body,
        msg.aiSuggestion?.sentiment || null
      );
      if (sentiment === 'positive') bucket.positiveCount += 1;
      else if (sentiment === 'negative') bucket.negativeCount += 1;
      else bucket.neutralCount += 1;
    }

    const phone = normalizePhoneDigits(msg.customerPhone);
    if (phone.length >= 6) {
      const list = byPhone.get(phone) || [];
      list.push(msg);
      byPhone.set(phone, list);
    }
  }

  const allResponseMinutes: number[] = [];
  for (const thread of byPhone.values()) {
    thread.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

    for (let i = 0; i < thread.length; i += 1) {
      const msg = thread[i];
      if (msg.direction !== 'inbound') continue;

      const dayKey = String(msg.createdAt || '').slice(0, 10);
      const bucket = dayMap.get(dayKey);
      if (!bucket) continue;

      const inMs = Date.parse(msg.createdAt);
      if (!Number.isFinite(inMs)) continue;

      let replyMs: number | null = null;
      for (let j = i + 1; j < thread.length; j += 1) {
        const candidate = thread[j];
        if (candidate.direction === 'inbound') {
          continue;
        }
        const outMs = Date.parse(candidate.createdAt);
        if (Number.isFinite(outMs) && outMs >= inMs && outMs - inMs <= WHATSAPP_SERVICE_WINDOW_MS) {
          replyMs = outMs;
          break;
        }
      }

      if (replyMs === null && msg.repliedAt) {
        const repMs = Date.parse(msg.repliedAt);
        if (Number.isFinite(repMs) && repMs >= inMs && repMs - inMs <= WHATSAPP_SERVICE_WINDOW_MS) {
          replyMs = repMs;
        }
      }

      if (replyMs !== null) {
        const diffMin = Math.max(0.1, Math.round(((replyMs - inMs) / 60_000) * 10) / 10);
        bucket.responseMinutes.push(diffMin);
        allResponseMinutes.push(diffMin);
      }
    }
  }

  const dailySeries: WhatsappInboxDailyMetricPoint[] = [];
  let totalInbound = 0;
  let totalOutbound = 0;
  let totalTriggered = 0;
  let positiveTotal = 0;
  let neutralTotal = 0;
  let negativeTotal = 0;

  for (const bucket of dayMap.values()) {
    const totalVolume = bucket.inboundCount + bucket.outboundCount;
    totalInbound += bucket.inboundCount;
    totalOutbound += bucket.outboundCount;
    totalTriggered += bucket.triggeredCount;
    positiveTotal += bucket.positiveCount;
    neutralTotal += bucket.neutralCount;
    negativeTotal += bucket.negativeCount;

    const scoredDay = bucket.positiveCount + bucket.neutralCount + bucket.negativeCount;
    const sentimentScore =
      scoredDay > 0
        ? Math.round(((bucket.positiveCount * 100 + bucket.neutralCount * 50) / scoredDay))
        : null;

    const sortedResp = [...bucket.responseMinutes].sort((a, b) => a - b);
    const avgResponseMinutes =
      sortedResp.length > 0
        ? Math.round((sortedResp.reduce((sum, v) => sum + v, 0) / sortedResp.length) * 10) / 10
        : null;
    const medianResponseMinutes = computeMedian(sortedResp);
    const withinSlaCount = sortedResp.filter((m) => m <= 15).length;

    dailySeries.push({
      date: bucket.date,
      label: bucket.label,
      inboundCount: bucket.inboundCount,
      outboundCount: bucket.outboundCount,
      triggeredCount: bucket.triggeredCount,
      totalVolume,
      positiveCount: bucket.positiveCount,
      neutralCount: bucket.neutralCount,
      negativeCount: bucket.negativeCount,
      sentimentScore,
      avgResponseMinutes,
      medianResponseMinutes,
      repliedCount: sortedResp.length,
      withinSlaCount,
    });
  }

  const totalVolume = totalInbound + totalOutbound;
  const peakCandidate = dailySeries.reduce<WhatsappInboxDailyMetricPoint | null>((best, cur) => {
    if (!best || cur.totalVolume > best.totalVolume) return cur;
    return best;
  }, null);
  const peakDay =
    peakCandidate && peakCandidate.totalVolume > 0
      ? {
          date: peakCandidate.date,
          label: peakCandidate.label,
          totalVolume: peakCandidate.totalVolume,
          inboundCount: peakCandidate.inboundCount,
          outboundCount: peakCandidate.outboundCount,
        }
      : null;

  const totalScored = positiveTotal + neutralTotal + negativeTotal;
  const avgSentimentScore =
    totalScored > 0
      ? Math.round((positiveTotal * 100 + neutralTotal * 50) / totalScored)
      : null;

  const sortedAllResp = [...allResponseMinutes].sort((a, b) => a - b);
  const avgMinutes =
    sortedAllResp.length > 0
      ? Math.round((sortedAllResp.reduce((sum, v) => sum + v, 0) / sortedAllResp.length) * 10) / 10
      : null;
  const medianMinutes = computeMedian(sortedAllResp);
  const fastestMinutes = sortedAllResp.length > 0 ? sortedAllResp[0] : null;
  const p90Minutes = computePercentile(sortedAllResp, 90);
  const slaWithin15mCount = sortedAllResp.filter((m) => m <= 15).length;

  const bucketDefs: Array<{ id: string; label: string; test: (m: number) => boolean }> = [
    { id: 'under_2m', label: '< 2m', test: (m) => m < 2 },
    { id: '2_to_5m', label: '2–5m', test: (m) => m >= 2 && m < 5 },
    { id: '5_to_15m', label: '5–15m', test: (m) => m >= 5 && m <= 15 },
    { id: '15_to_60m', label: '15–60m', test: (m) => m > 15 && m <= 60 },
    { id: 'over_60m', label: '> 60m', test: (m) => m > 60 },
  ];
  const responseTimeBuckets: WhatsappResponseTimeBucket[] = bucketDefs.map((b) => {
    const count = sortedAllResp.filter(b.test).length;
    return {
      id: b.id,
      label: b.label,
      count,
      sharePct: sortedAllResp.length > 0 ? Math.round((count / sortedAllResp.length) * 100) : 0,
    };
  });

  return {
    restaurantId: params.restaurantId,
    windowDays,
    dailySeries,
    volumeSummary: {
      totalVolume,
      totalInbound,
      totalOutbound,
      totalTriggered,
      avgDailyVolume: Math.round((totalVolume / windowDays) * 10) / 10,
      peakDay,
    },
    sentimentSummary: {
      positiveCount: positiveTotal,
      neutralCount: neutralTotal,
      negativeCount: negativeTotal,
      totalScored,
      positivePct: totalScored > 0 ? Math.round((positiveTotal / totalScored) * 100) : null,
      neutralPct: totalScored > 0 ? Math.round((neutralTotal / totalScored) * 100) : null,
      negativePct: totalScored > 0 ? Math.round((negativeTotal / totalScored) * 100) : null,
      avgSentimentScore,
    },
    responseTimeSummary: {
      avgMinutes,
      medianMinutes,
      fastestMinutes,
      p90Minutes,
      repliedCount: sortedAllResp.length,
      totalInboundInWindow: totalInbound,
      responseRatePct:
        totalInbound > 0 ? Math.min(100, Math.round((sortedAllResp.length / totalInbound) * 100)) : null,
      slaWithin15mPct:
        sortedAllResp.length > 0
          ? Math.round((slaWithin15mCount / sortedAllResp.length) * 100)
          : null,
    },
    responseTimeBuckets,
    generatedAt: new Date(nowMs).toISOString(),
  };
}
