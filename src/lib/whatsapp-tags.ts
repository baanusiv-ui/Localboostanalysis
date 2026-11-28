export type WhatsappTagKey =
  | 'support'
  | 'reservation'
  | 'order'
  | 'menu'
  | 'enquiry'
  | 'feedback'
  | 'general';

export type WhatsappConversationSortKey =
  | 'recent'
  | 'intent_priority'
  | 'tag_alpha'
  | 'unread_first';

export interface WhatsappTagDefinition {
  key: WhatsappTagKey;
  label: string;
  defaultIntent: string;
  priority: number;
  description: string;
}

export interface WhatsappMetadataTag {
  key: WhatsappTagKey;
  label: string;
  intent: string;
  source: 'auto_intent' | 'manual';
  priority: number;
  confidence: 'high' | 'medium';
  detectedAt: string | null;
  reason?: string;
}

export interface WhatsappConversationTagOverride {
  added: WhatsappTagKey[];
  removed: WhatsappTagKey[];
  updatedAt: string;
}

export interface WhatsappTagSourceMessage {
  direction?: 'inbound' | 'outbound' | string;
  body?: string | null;
  intent?: string | null;
  aiSuggestion?: {
    intent?: string | null;
    escalateToHuman?: boolean;
  } | null;
  escalated?: boolean;
  createdAt?: string | null;
}

export const WHATSAPP_TAG_CATALOG: readonly WhatsappTagDefinition[] = [
  {
    key: 'support',
    label: 'Support',
    defaultIntent: 'complaint',
    priority: 1,
    description: 'Complaints, urgent issues, refunds, cancellations, or help requests',
  },
  {
    key: 'reservation',
    label: 'Reservation',
    defaultIntent: 'reservation',
    priority: 2,
    description: 'Table bookings, seating requests, guest counts, and dining slots',
  },
  {
    key: 'order',
    label: 'Order',
    defaultIntent: 'order',
    priority: 3,
    description: 'Takeaway parcels, delivery status, catering, and billing requests',
  },
  {
    key: 'menu',
    label: 'Menu & Pricing',
    defaultIntent: 'menu_enquiry',
    priority: 4,
    description: 'Menu items, daily specials, dietary options, and dish pricing',
  },
  {
    key: 'enquiry',
    label: 'Enquiry',
    defaultIntent: 'enquiry',
    priority: 5,
    description: 'Opening hours, address, parking, events, and general questions',
  },
  {
    key: 'feedback',
    label: 'Feedback',
    defaultIntent: 'feedback',
    priority: 6,
    description: 'Guest reviews, compliments, ratings, and dining suggestions',
  },
  {
    key: 'general',
    label: 'General',
    defaultIntent: 'general',
    priority: 7,
    description: 'General conversation with no specialized intent detected',
  },
] as const;

const TAG_DEF_BY_KEY = new Map<WhatsappTagKey, WhatsappTagDefinition>(
  WHATSAPP_TAG_CATALOG.map((def) => [def.key, def])
);

export function isValidWhatsappTagKey(value: unknown): value is WhatsappTagKey {
  return typeof value === 'string' && TAG_DEF_BY_KEY.has(value as WhatsappTagKey);
}

export function getWhatsappTagDefinition(key: WhatsappTagKey): WhatsappTagDefinition {
  return TAG_DEF_BY_KEY.get(key) || WHATSAPP_TAG_CATALOG[WHATSAPP_TAG_CATALOG.length - 1];
}

export function mapIntentToTagKey(intent: string | null | undefined): WhatsappTagKey {
  const normalized = String(intent || '')
    .trim()
    .toLowerCase();
  if (normalized === 'complaint' || normalized === 'support' || normalized === 'escalation') {
    return 'support';
  }
  if (normalized === 'reservation' || normalized === 'booking') {
    return 'reservation';
  }
  if (normalized === 'order' || normalized === 'takeaway' || normalized === 'delivery') {
    return 'order';
  }
  if (normalized === 'menu_enquiry' || normalized === 'menu') {
    return 'menu';
  }
  if (normalized === 'enquiry' || normalized === 'inquiry') {
    return 'enquiry';
  }
  if (normalized === 'feedback' || normalized === 'review') {
    return 'feedback';
  }
  return 'general';
}

interface IntentPatternRule {
  key: WhatsappTagKey;
  intent: string;
  reason: string;
  pattern: RegExp;
}

const INTENT_PATTERN_RULES: readonly IntentPatternRule[] = [
  {
    key: 'support',
    intent: 'complaint',
    reason: 'Support or issue keywords detected',
    pattern:
      /(\b(support|help|assist|assistance|issue|problem|complain\w*|refund|cancel\w*|wrong order|missing item|missing|overcharg\w*|cold food|stale|spoiled|rude|hair|dirty|worst|bad food|horrible|unacceptable|terrible|late delivery|delayed|delay|damaged|broken|not delivered|never arrived|double charged|urgent)\b|உதவி|புகார்|பிரச்சனை|தாமதம்|மோசம்|கெட்டுப்|பணம் திரும்ப)/i,
  },
  {
    key: 'reservation',
    intent: 'reservation',
    reason: 'Table reservation keywords detected',
    pattern:
      /(\b(reserv\w*|book(?:ing|ed)?\s*(?:a\s*)?(?:table|seat|slot)?|table\s*(?:for|booking|availab\w*)|seat(?:s|ing)?\s*(?:for|availab\w*)|guests?|family of|party of|dine[\s-]*in|dinner\s*(?:table|slot|for|tonight)|lunch\s*(?:table|slot|for|today)|tonight\s*at\s*\d)\b|முன்பதிவு|மேசை|டேபிள்)/i,
  },
  {
    key: 'order',
    intent: 'order',
    reason: 'Order or takeaway keywords detected',
    pattern:
      /(\b(order(?:ed|ing|s)?|takeaway|take[\s-]*away|parcel|delivery|deliver|pickup|pick[\s-]*up|pack|swiggy|zomato|catering|bulk order|eta|order status|invoice|bill)\b|ஆர்டர்|பார்சல்|டெலிவரி)/i,
  },
  {
    key: 'menu',
    intent: 'menu_enquiry',
    reason: 'Menu or pricing keywords detected',
    pattern:
      /(\b(menu|price|prices|pricing|rate|rates|cost|specials?|biryani|dosa|mutton|chicken|veg|non[\s-]*veg|vegan|gluten|payasam|paanagam|dish(?:es)?|today'?s|vilai|saapadu)\b|மெனு|விலை|சிறப்பு|உணவு)/i,
  },
  {
    key: 'enquiry',
    intent: 'enquiry',
    reason: 'Hours, location, or general enquiry detected',
    pattern:
      /(\b(open(?:ing)?|clos(?:e|ing)|hours|timings?|address|location|directions?|where\s+are\s+you|parking|event|party\s+hall|wedding|banquet|contact|phone\s+number|enquir\w*|inquir\w*|info)\b|நேரம்|முகவரி|எங்கே|பார்க்கிங்|விழா)/i,
  },
  {
    key: 'feedback',
    intent: 'feedback',
    reason: 'Guest review or feedback keywords detected',
    pattern:
      /(\b(feedback|review|rating|delicious|amazing|tasty|loved\s+it|superb|awesome|excellent|wonderful|good food|great food|thank you|thanks|nandri|arumai|nalla)\b|நன்றி|சுவை|அருமை|நல்லா)/i,
  },
];

export function detectIntentTagsFromText(
  text: string
): Array<{ key: WhatsappTagKey; intent: string; reason: string }> {
  const clean = String(text || '').trim();
  if (!clean) return [];

  const matches: Array<{ key: WhatsappTagKey; intent: string; reason: string }> = [];
  for (const rule of INTENT_PATTERN_RULES) {
    if (rule.pattern.test(clean)) {
      matches.push({
        key: rule.key,
        intent: rule.intent,
        reason: rule.reason,
      });
    }
  }
  return matches;
}

export function deriveConversationMetadataTags(params: {
  messages?: WhatsappTagSourceMessage[];
  latestIntent?: string | null;
  latestAiSuggestion?: {
    intent?: string | null;
    escalateToHuman?: boolean;
  } | null;
  escalated?: boolean;
  override?: WhatsappConversationTagOverride | null;
}): {
  primaryTag: WhatsappMetadataTag;
  tags: WhatsappMetadataTag[];
  tagKeys: WhatsappTagKey[];
  intentPriority: number;
} {
  const byKey = new Map<WhatsappTagKey, WhatsappMetadataTag>();

  const upsertTag = (
    key: WhatsappTagKey,
    opts: {
      intent?: string;
      source: 'auto_intent' | 'manual';
      confidence: 'high' | 'medium';
      detectedAt?: string | null;
      reason?: string;
    }
  ) => {
    const def = getWhatsappTagDefinition(key);
    const existing = byKey.get(key);
    const nextDetectedAt = opts.detectedAt || existing?.detectedAt || null;

    if (!existing) {
      byKey.set(key, {
        key,
        label: def.label,
        intent: opts.intent || def.defaultIntent,
        source: opts.source,
        priority: def.priority,
        confidence: opts.confidence,
        detectedAt: nextDetectedAt,
        reason: opts.reason,
      });
      return;
    }

    // Preserve manual source if explicitly added; upgrade confidence when confirmed
    const preferNewerTimestamp =
      opts.detectedAt &&
      (!existing.detectedAt || Date.parse(opts.detectedAt) >= Date.parse(existing.detectedAt));

    byKey.set(key, {
      ...existing,
      source: existing.source === 'manual' || opts.source === 'manual' ? 'manual' : 'auto_intent',
      confidence:
        existing.confidence === 'high' || opts.confidence === 'high' ? 'high' : 'medium',
      detectedAt: preferNewerTimestamp ? opts.detectedAt || existing.detectedAt : existing.detectedAt,
      reason: existing.confidence === 'high' ? existing.reason : opts.reason || existing.reason,
    });
  };

  const allMessages = Array.isArray(params.messages) ? params.messages : [];
  const inboundMessages = allMessages.filter((m) => m.direction !== 'outbound');
  const candidateMessages = inboundMessages.length > 0 ? inboundMessages : allMessages;

  // 1. Inspect stored intents, AI suggestions, escalations, and message text across inbound messages
  for (const msg of candidateMessages) {
    const msgTime = msg.createdAt || null;

    if (msg.escalated || msg.aiSuggestion?.escalateToHuman) {
      upsertTag('support', {
        intent: 'complaint',
        source: 'auto_intent',
        confidence: 'high',
        detectedAt: msgTime,
        reason: 'Escalated conversation requiring operator support',
      });
    }

    if (msg.aiSuggestion?.intent && msg.aiSuggestion.intent !== 'general') {
      const mapped = mapIntentToTagKey(msg.aiSuggestion.intent);
      if (mapped !== 'general') {
        upsertTag(mapped, {
          intent: msg.aiSuggestion.intent,
          source: 'auto_intent',
          confidence: 'high',
          detectedAt: msgTime,
          reason: `Detected from AI intent (${msg.aiSuggestion.intent.replace('_', ' ')})`,
        });
      }
    }

    if (msg.intent && msg.intent !== 'general') {
      const mapped = mapIntentToTagKey(msg.intent);
      if (mapped !== 'general') {
        upsertTag(mapped, {
          intent: msg.intent,
          source: 'auto_intent',
          confidence: 'high',
          detectedAt: msgTime,
          reason: `Detected from message intent (${msg.intent.replace('_', ' ')})`,
        });
      }
    }

    // Only scan inbound message bodies for keyword-based multi-intent detection
    if (msg.direction !== 'outbound' && msg.body) {
      const textMatches = detectIntentTagsFromText(msg.body);
      for (const hit of textMatches) {
        upsertTag(hit.key, {
          intent: hit.intent,
          source: 'auto_intent',
          confidence: 'medium',
          detectedAt: msgTime,
          reason: hit.reason,
        });
      }
    }
  }

  // 2. Include conversation-level latestIntent / latestAiSuggestion / escalated signals
  if (params.escalated || params.latestAiSuggestion?.escalateToHuman) {
    upsertTag('support', {
      intent: 'complaint',
      source: 'auto_intent',
      confidence: 'high',
      reason: 'Conversation flagged for human support',
    });
  }

  if (params.latestAiSuggestion?.intent && params.latestAiSuggestion.intent !== 'general') {
    const mapped = mapIntentToTagKey(params.latestAiSuggestion.intent);
    if (mapped !== 'general') {
      upsertTag(mapped, {
        intent: params.latestAiSuggestion.intent,
        source: 'auto_intent',
        confidence: 'high',
        reason: `Detected from AI intent (${params.latestAiSuggestion.intent.replace('_', ' ')})`,
      });
    }
  }

  if (params.latestIntent && params.latestIntent !== 'general') {
    const mapped = mapIntentToTagKey(params.latestIntent);
    if (mapped !== 'general') {
      upsertTag(mapped, {
        intent: params.latestIntent,
        source: 'auto_intent',
        confidence: 'high',
        reason: `Detected from conversation intent (${params.latestIntent.replace('_', ' ')})`,
      });
    }
  }

  // 3. Apply manual operator overrides (removals first, then explicit additions)
  const override = params.override;
  if (override) {
    for (const removedKey of override.removed || []) {
      if (isValidWhatsappTagKey(removedKey)) {
        byKey.delete(removedKey);
      }
    }
    for (const addedKey of override.added || []) {
      if (isValidWhatsappTagKey(addedKey)) {
        const def = getWhatsappTagDefinition(addedKey);
        upsertTag(addedKey, {
          intent: def.defaultIntent,
          source: 'manual',
          confidence: 'high',
          detectedAt: override.updatedAt || null,
          reason: 'Manually tagged by operator',
        });
      }
    }
  }

  // 4. Remove 'general' when any specialized intent tag is present; fallback to 'general' if empty
  if (byKey.size > 1 && byKey.has('general')) {
    byKey.delete('general');
  }

  if (byKey.size === 0) {
    const def = getWhatsappTagDefinition('general');
    const latestTime =
      candidateMessages.length > 0
        ? candidateMessages[candidateMessages.length - 1]?.createdAt || null
        : null;
    byKey.set('general', {
      key: 'general',
      label: def.label,
      intent: def.defaultIntent,
      source: 'auto_intent',
      priority: def.priority,
      confidence: 'medium',
      detectedAt: latestTime,
      reason: 'Default fallback tag',
    });
  }

  const tags = Array.from(byKey.values()).sort(
    (a, b) => a.priority - b.priority || a.label.localeCompare(b.label)
  );
  const primaryTag = tags[0];

  return {
    primaryTag,
    tags,
    tagKeys: tags.map((t) => t.key),
    intentPriority: primaryTag.priority,
  };
}

export interface SortableWhatsappConversation {
  lastMessageAt: string;
  unreadCount?: number;
  escalated?: boolean;
  intentPriority?: number;
  primaryTag?: WhatsappMetadataTag;
  metadataTags?: WhatsappMetadataTag[];
  customerName?: string;
}

export function sortWhatsappConversations<T extends SortableWhatsappConversation>(
  conversations: readonly T[],
  sortBy: WhatsappConversationSortKey
): T[] {
  const copy = [...conversations];

  const getTime = (item: T): number => {
    const ms = Date.parse(item.lastMessageAt || '');
    return Number.isFinite(ms) ? ms : 0;
  };

  const getPriority = (item: T): number => {
    if (typeof item.intentPriority === 'number' && Number.isFinite(item.intentPriority)) {
      return item.intentPriority;
    }
    if (item.primaryTag) return item.primaryTag.priority;
    if (item.metadataTags && item.metadataTags.length > 0) return item.metadataTags[0].priority;
    return 7;
  };

  const getTagLabel = (item: T): string => {
    return item.primaryTag?.label || item.metadataTags?.[0]?.label || 'General';
  };

  copy.sort((a, b) => {
    if (sortBy === 'intent_priority') {
      const pDiff = getPriority(a) - getPriority(b);
      if (pDiff !== 0) return pDiff;
      const escDiff = Number(Boolean(b.escalated)) - Number(Boolean(a.escalated));
      if (escDiff !== 0) return escDiff;
      return getTime(b) - getTime(a);
    }

    if (sortBy === 'tag_alpha') {
      const labelDiff = getTagLabel(a).localeCompare(getTagLabel(b));
      if (labelDiff !== 0) return labelDiff;
      return getTime(b) - getTime(a);
    }

    if (sortBy === 'unread_first') {
      const unreadA = a.unreadCount || 0;
      const unreadB = b.unreadCount || 0;
      const hasUnreadDiff = Number(unreadB > 0) - Number(unreadA > 0);
      if (hasUnreadDiff !== 0) return hasUnreadDiff;
      if (unreadB !== unreadA) return unreadB - unreadA;
      const pDiff = getPriority(a) - getPriority(b);
      if (pDiff !== 0) return pDiff;
      return getTime(b) - getTime(a);
    }

    // Default: 'recent'
    return getTime(b) - getTime(a);
  });

  return copy;
}

export function getWhatsappTagStyles(key: WhatsappTagKey): {
  badge: string;
  activeFilter: string;
  dot: string;
} {
  switch (key) {
    case 'support':
      return {
        badge: 'bg-rose-50 text-rose-800 border-rose-200',
        activeFilter: 'bg-rose-700 text-white border-rose-700',
        dot: 'bg-rose-600',
      };
    case 'reservation':
      return {
        badge: 'bg-indigo-50 text-indigo-800 border-indigo-200',
        activeFilter: 'bg-indigo-700 text-white border-indigo-700',
        dot: 'bg-indigo-600',
      };
    case 'order':
      return {
        badge: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        activeFilter: 'bg-emerald-700 text-white border-emerald-700',
        dot: 'bg-emerald-600',
      };
    case 'menu':
      return {
        badge: 'bg-amber-50 text-amber-800 border-amber-200',
        activeFilter: 'bg-amber-700 text-white border-amber-700',
        dot: 'bg-amber-600',
      };
    case 'enquiry':
      return {
        badge: 'bg-sky-50 text-sky-800 border-sky-200',
        activeFilter: 'bg-sky-700 text-white border-sky-700',
        dot: 'bg-sky-600',
      };
    case 'feedback':
      return {
        badge: 'bg-teal-50 text-teal-800 border-teal-200',
        activeFilter: 'bg-teal-700 text-white border-teal-700',
        dot: 'bg-teal-600',
      };
    case 'general':
    default:
      return {
        badge: 'bg-slate-100 text-slate-700 border-slate-200',
        activeFilter: 'bg-slate-800 text-white border-slate-800',
        dot: 'bg-slate-500',
      };
  }
}
