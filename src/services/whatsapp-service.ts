import {canAdvanceWhatsappDelivery,mergeWhatsappDelivery} from '../lib/wacrm-delivery-status.ts';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import {
  getDoc,
  nextNumericId,
  patchDoc,
  queryCollection,
  setDoc,
} from '../db/firestore-rest.ts';
import {
  buildMetaGraphMessagePayload,
  buildWhatsappMessageRecord,
  DEFAULT_WHATSAPP_API_VERSION,
  DEFAULT_WHATSAPP_DISPLAY_PHONE,
  DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
  evaluate24HourServiceWindow,
  normalizePhoneDigits,
  parseMetaWebhookPayload,
  redactWhatsappSecretString,
  redactWhatsappSecrets,
  resolveWhatsappGraphApiVersion,
  type ParsedMetaWebhookPayload,
  type ParsedWebhookInboundMessage,
  type ParsedWebhookStatusUpdate,
  type WhatsappAiSuggestion,
  type WhatsappDeliveryMode,
  type WhatsappIntentType,
  type WhatsappInteractiveButton,
  type WhatsappInteractiveListSection,
  type WhatsappMediaMetadata,
  type WhatsappMessageRecord,
  type WhatsappMessageStatus,
  type WhatsappMessageType,
  type WhatsappOutboundMode,
} from '../lib/whatsapp.ts';
import {
  deriveConversationMetadataTags,
  isValidWhatsappTagKey,
  type WhatsappConversationTagOverride,
  type WhatsappMetadataTag,
  type WhatsappTagKey,
} from '../lib/whatsapp-tags.ts';
import { generateStructuredOutput } from './ai-provider.ts';

export type WhatsappAutomationTriggerKey =
  | 'new_customer_message'
  | 'new_enquiry'
  | 'negative_feedback'
  | 'customer_complaint'
  | 'unanswered_conversation'
  | 'follow_up_due'
  | 'new_lead';

export interface WhatsappAutomationTriggerConfig {
  trigger: WhatsappAutomationTriggerKey;
  label: string;
  description: string;
  enabled: boolean;
  actions: {
    generateAiSuggestedReply: boolean;
    createCrmActivity: boolean;
    notifyOperator: boolean;
    allowPromotionalOutbound: boolean; // Always guarded by explicit opt-in consent
  };
  unansweredThresholdMinutes?: number;
  lastTriggeredAt: string | null;
  triggerCount: number;
}

export interface WhatsappApiErrorEntry {
  id: string;
  at: string;
  operation: string;
  httpStatus: number | null;
  code?: string | number | null;
  message: string;
}

export interface WhatsappDeadLetterItem {
  id: string;
  restaurantId: number;
  kind: 'webhook_inbound' | 'outbound_send';
  createdAt: string;
  retryCount: number;
  lastError: string;
  status: 'pending' | 'retried_ok' | 'discarded';
  payloadPreview: Record<string, any>;
}

export interface WhatsappCrmContactMirror {
  normalizedPhone: string;
  customerId: number | null;
  customerName: string;
  waId: string;
  firstContactAt: string;
  lastContactAt: string;
  lastInboundAt: string | null;
  enquiries: string[];
  feedback: string[];
  preferences: string[];
  leadStatus: 'new_lead' | 'engaged' | 'returning' | 'vip' | 'needs_attention';
  followUpStatus: 'none' | 'pending' | 'scheduled' | 'completed';
  whatsappOptIn: boolean;
  doNotContact: boolean;
  messageCount: number;
  escalatedCount: number;
  syncedToFirestore: boolean;
  updatedAt: string;
}

export interface WhatsappHealthTelemetry {
  phoneNumberId: string;
  displayPhoneNumber: string;
  webhookVerified: boolean;
  lastWebhookVerifiedAt: string | null;
  webhookSubscribed: boolean;
  webhookFields: string[];
  lastWebhookEventAt: string | null;
  lastIncomingMessageAt: string | null;
  lastOutgoingMessageAt: string | null;
  webhookSignatureValidCount: number;
  webhookSignatureRejectedCount: number;
  apiErrors: WhatsappApiErrorEntry[];
  deliveryStats: {
    received: number;
    sent: number;
    delivered: number;
    read: number;
    failed: number;
    sandboxQueued: number;
  };
}

export interface WhatsappConversationSummary {
  customerPhone: string;
  customerName: string;
  waId: string;
  lastMessageAt: string;
  lastMessagePreview: string;
  lastMessageDirection: 'inbound' | 'outbound';
  lastMessageStatus: WhatsappMessageStatus;
  unreadCount: number;
  messageCount: number;
  latestIntent: WhatsappIntentType;
  primaryTag: WhatsappMetadataTag;
  metadataTags: WhatsappMetadataTag[];
  intentPriority: number;
  hasManualTagOverride: boolean;
  escalated: boolean;
  hasPendingAiSuggestion: boolean;
  latestAiSuggestion: WhatsappAiSuggestion | null;
  serviceWindow: {
    isOpen: boolean;
    lastInboundAt: string | null;
    expiresAt: string | null;
    remainingMinutes: number;
  };
  crm: WhatsappCrmContactMirror | null;
}

interface RestaurantWhatsappStore {
  restaurantId: number;
  messages: WhatsappMessageRecord[];
  processedWamids: Record<string, number>; // wamid -> message id
  outboundIdempotency: Record<string, number>; // idempotencyKey -> message id
  crmContacts: Record<string, WhatsappCrmContactMirror>; // normalizedPhone -> mirror
  conversationTags?: Record<string, WhatsappConversationTagOverride>; // normalizedPhone -> tag override
  automations: WhatsappAutomationTriggerConfig[];
  deadLetters: WhatsappDeadLetterItem[];
  health: WhatsappHealthTelemetry;
}

interface PersistedWhatsappState {
  version: number;
  restaurants: Record<string, RestaurantWhatsappStore>;
}

export interface WhatsappRealtimeEvent {
  restaurantId: number;
  type:
    | 'whatsapp:message'
    | 'whatsapp:status'
    | 'whatsapp:suggestion'
    | 'whatsapp:health'
    | 'whatsapp:crm'
    | 'whatsapp:automation';
  payload: Record<string, any>;
  timestamp: string;
}

export const whatsappRealtimeBus = new EventEmitter();
whatsappRealtimeBus.setMaxListeners(100);

const DEFAULT_STORE_PATH = path.resolve(process.cwd(), '.data', 'whatsapp-two-way-state.json');
let activeStorePath = DEFAULT_STORE_PATH;
let stateCache: PersistedWhatsappState | null = null;
let persistTimer: NodeJS.Timeout | null = null;

export function setWhatsappStorePathForTest(customPath: string | null) {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  activeStorePath = customPath || DEFAULT_STORE_PATH;
  stateCache = null;
}

export function buildDefaultWhatsappAutomations(): WhatsappAutomationTriggerConfig[] {
  return [
    {
      trigger: 'new_customer_message',
      label: 'New Customer Message',
      description: 'Generate bilingual Tamil & English AI suggested reply and sync contact to CRM.',
      enabled: true,
      actions: {
        generateAiSuggestedReply: true,
        createCrmActivity: true,
        notifyOperator: false,
        allowPromotionalOutbound: false,
      },
      lastTriggeredAt: null,
      triggerCount: 0,
    },
    {
      trigger: 'new_enquiry',
      label: 'New Enquiry (Menu / Table / Catering)',
      description: 'Classify customer enquiry, draft Tamil & English response, and log lead follow-up.',
      enabled: true,
      actions: {
        generateAiSuggestedReply: true,
        createCrmActivity: true,
        notifyOperator: true,
        allowPromotionalOutbound: false,
      },
      lastTriggeredAt: null,
      triggerCount: 0,
    },
    {
      trigger: 'negative_feedback',
      label: 'Negative Feedback',
      description: 'Flag sentiment, draft empathetic apology, and notify restaurant manager immediately.',
      enabled: true,
      actions: {
        generateAiSuggestedReply: true,
        createCrmActivity: true,
        notifyOperator: true,
        allowPromotionalOutbound: false,
      },
      lastTriggeredAt: null,
      triggerCount: 0,
    },
    {
      trigger: 'customer_complaint',
      label: 'Customer Complaint (Human Escalation)',
      description: 'Escalate immediately to human operator, block automated sending, and log urgent CRM alert.',
      enabled: true,
      actions: {
        generateAiSuggestedReply: true,
        createCrmActivity: true,
        notifyOperator: true,
        allowPromotionalOutbound: false,
      },
      lastTriggeredAt: null,
      triggerCount: 0,
    },
    {
      trigger: 'unanswered_conversation',
      label: 'Unanswered Conversation Alert',
      description: 'Notify operator when an inbound WhatsApp conversation awaits a reply past SLA threshold.',
      enabled: true,
      actions: {
        generateAiSuggestedReply: false,
        createCrmActivity: false,
        notifyOperator: true,
        allowPromotionalOutbound: false,
      },
      unansweredThresholdMinutes: 15,
      lastTriggeredAt: null,
      triggerCount: 0,
    },
    {
      trigger: 'follow_up_due',
      label: 'Follow-Up Due',
      description: 'Create CRM follow-up task and operator reminder for open catering/table enquiries.',
      enabled: true,
      actions: {
        generateAiSuggestedReply: true,
        createCrmActivity: true,
        notifyOperator: true,
        allowPromotionalOutbound: false,
      },
      lastTriggeredAt: null,
      triggerCount: 0,
    },
    {
      trigger: 'new_lead',
      label: 'New WhatsApp Lead',
      description: 'Create CRM customer record on first WhatsApp contact without duplicates.',
      enabled: true,
      actions: {
        generateAiSuggestedReply: true,
        createCrmActivity: true,
        notifyOperator: true,
        allowPromotionalOutbound: false,
      },
      lastTriggeredAt: null,
      triggerCount: 0,
    },
  ];
}

function createEmptyRestaurantStore(restaurantId: number): RestaurantWhatsappStore {
  return {
    restaurantId,
    messages: [],
    processedWamids: {},
    outboundIdempotency: {},
    crmContacts: {},
    conversationTags: {},
    automations: buildDefaultWhatsappAutomations(),
    deadLetters: [],
    health: {
      phoneNumberId: DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
      displayPhoneNumber: DEFAULT_WHATSAPP_DISPLAY_PHONE,
      webhookVerified: false,
      lastWebhookVerifiedAt: null,
      webhookSubscribed: false,
      webhookFields: [],
      lastWebhookEventAt: null,
      lastIncomingMessageAt: null,
      lastOutgoingMessageAt: null,
      webhookSignatureValidCount: 0,
      webhookSignatureRejectedCount: 0,
      apiErrors: [],
      deliveryStats: {
        received: 0,
        sent: 0,
        delivered: 0,
        read: 0,
        failed: 0,
        sandboxQueued: 0,
      },
    },
  };
}

function loadState(): PersistedWhatsappState {
  if (stateCache) return stateCache;
  try {
    if (fs.existsSync(activeStorePath)) {
      const raw = fs.readFileSync(activeStorePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.restaurants) {
        stateCache = parsed as PersistedWhatsappState;
        return stateCache;
      }
    }
  } catch (err) {
    console.warn('WhatsApp state file read warning, starting fresh:', err);
  }
  stateCache = { version: 1, restaurants: {} };
  return stateCache;
}

export function flushWhatsappStateSync() {
  if (!stateCache) return;
  try {
    const dir = path.dirname(activeStorePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${activeStorePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(stateCache, null, 2), 'utf8');
    fs.renameSync(tmpPath, activeStorePath);
  } catch (err) {
    console.error('Failed persisting WhatsApp state:', err);
  }
}

function schedulePersist() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    flushWhatsappStateSync();
  }, 150);
}

function getRestaurantStore(restaurantId: number): RestaurantWhatsappStore {
  const state = loadState();
  const key = String(restaurantId);
  if (!state.restaurants[key]) {
    state.restaurants[key] = createEmptyRestaurantStore(restaurantId);
  }
  const store = state.restaurants[key];
  if (!Array.isArray(store.automations) || store.automations.length === 0) {
    store.automations = buildDefaultWhatsappAutomations();
  }
  if (!store.conversationTags || typeof store.conversationTags !== 'object') {
    store.conversationTags = {};
  }
  return store;
}

function emitRealtime(event: Omit<WhatsappRealtimeEvent, 'timestamp'>) {
  const fullEvent: WhatsappRealtimeEvent = {
    ...event,
    payload: redactWhatsappSecrets(event.payload),
    timestamp: new Date().toISOString(),
  };
  whatsappRealtimeBus.emit('event', fullEvent);
  whatsappRealtimeBus.emit(`restaurant:${event.restaurantId}`, fullEvent);
}

function recomputeDeliveryStats(store: RestaurantWhatsappStore) {
  const stats = {
    received: 0,
    sent: 0,
    delivered: 0,
    read: 0,
    failed: 0,
    sandboxQueued: 0,
  };
  for (const m of store.messages) {
    if (m.direction === 'inbound') {
      stats.received += 1;
    } else {
      if (m.status === 'sent') stats.sent += 1;
      else if (m.status === 'delivered') stats.delivered += 1;
      else if (m.status === 'read') stats.read += 1;
      else if (m.status === 'failed') stats.failed += 1;
      else if (m.status === 'sandbox_queued') stats.sandboxQueued += 1;
    }
  }
  store.health.deliveryStats = stats;
}

export function recordWebhookVerificationTelemetry(restaurantId: number | null, ok: boolean) {
  const targetId = restaurantId && restaurantId > 0 ? restaurantId : 1;
  const store = getRestaurantStore(targetId);
  const now = new Date().toISOString();
  if (ok) {
    store.health.webhookVerified = true;
    store.health.lastWebhookVerifiedAt = now;
  }
  schedulePersist();
  emitRealtime({
    restaurantId: targetId,
    type: 'whatsapp:health',
    payload: { health: store.health },
  });
}

export function recordWebhookSignatureTelemetry(restaurantId: number | null, valid: boolean, reason?: string) {
  const targetId = restaurantId && restaurantId > 0 ? restaurantId : 1;
  const store = getRestaurantStore(targetId);
  if (valid) {
    store.health.webhookSignatureValidCount += 1;
  } else {
    store.health.webhookSignatureRejectedCount += 1;
    recordApiError(targetId, 'webhook_signature', 401, 'INVALID_SIGNATURE', reason || 'Invalid X-Hub-Signature-256');
  }
  schedulePersist();
}

export function recordApiError(
  restaurantId: number,
  operation: string,
  httpStatus: number | null,
  code: string | number | null,
  rawMessage: string
) {
  const store = getRestaurantStore(restaurantId);
  const entry: WhatsappApiErrorEntry = {
    id: `err_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    at: new Date().toISOString(),
    operation,
    httpStatus,
    code,
    message: redactWhatsappSecretString(String(rawMessage || 'Unknown WhatsApp API error')).slice(0, 400),
  };
  store.health.apiErrors.unshift(entry);
  if (store.health.apiErrors.length > 20) {
    store.health.apiErrors = store.health.apiErrors.slice(0, 20);
  }
  schedulePersist();
}

function recordDeadLetter(
  restaurantId: number,
  kind: 'webhook_inbound' | 'outbound_send',
  lastError: string,
  payloadPreview: Record<string, any>
): WhatsappDeadLetterItem {
  const store = getRestaurantStore(restaurantId);
  const item: WhatsappDeadLetterItem = {
    id: `dlq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    restaurantId,
    kind,
    createdAt: new Date().toISOString(),
    retryCount: 0,
    lastError: redactWhatsappSecretString(lastError).slice(0, 400),
    status: 'pending',
    payloadPreview: redactWhatsappSecrets(payloadPreview),
  };
  store.deadLetters.unshift(item);
  if (store.deadLetters.length > 50) {
    store.deadLetters = store.deadLetters.slice(0, 50);
  }
  schedulePersist();
  return item;
}

// =============================================================================
// INTENT CLASSIFICATION & AI-POWERED TAMIL + ENGLISH ASSISTANT
// =============================================================================

export function classifyWhatsappMessageHeuristics(body: string): {
  intent: WhatsappIntentType;
  sentiment: 'positive' | 'neutral' | 'negative';
  urgency: 'low' | 'medium' | 'high';
  escalateToHuman: boolean;
  escalationReason: string | null;
} {
  const text = String(body || '').toLowerCase();

  const complaintPatterns =
    /(complain|support|help|assist|issue|problem|worst|bad|cold food|stale|rude|refund|cancel|spoiled|hair|dirty|wrong order|missing item|overcharg|disgust|horrible|unacceptable|terrible|late delivery|delayed|cheat|mosam|kevalam|sari illa|pugar|உதவி|புகார்|பிரச்சனை|தாமதம்|மோசம்)/i;
  const reservationPatterns =
    /(book|table|reserv|seat|guests|tonight|dinner|lunch|family of|party of|slot|timing|முன்பதிவு|மேசை|டேபிள்)/i;
  const menuPatterns =
    /(menu|price|rate|special|biryani|dosa|mutton|chicken|veg|non-veg|payasam|paanagam|dish|available|cost|today'?s|vilai|saapadu|மெனு|விலை|சிறப்பு)/i;
  const orderPatterns =
    /(order|takeaway|parcel|delivery|pack|swiggy|zomato|pickup|ready|eta|status|bill|invoice|ஆர்டர்|பார்சல்)/i;
  const feedbackPatterns =
    /(feedback|review|delicious|amazing|tasty|loved|superb|awesome|good food|thank you|thanks|nandri|super|arumai|nalla|நன்றி|சுவை|அருமை)/i;
  const enquiryPatterns =
    /(open|close|hours|timing|address|location|where|parking|catering|event|party|bulk|hall|contact|phone|enquir|inquir|info|நேரம்|முகவரி)/i;

  if (complaintPatterns.test(text)) {
    return {
      intent: 'complaint',
      sentiment: 'negative',
      urgency: 'high',
      escalateToHuman: true,
      escalationReason: 'Customer complaint or service issue detected — requires human operator review.',
    };
  }
  if (reservationPatterns.test(text)) {
    return {
      intent: 'reservation',
      sentiment: 'neutral',
      urgency: 'medium',
      escalateToHuman: false,
      escalationReason: null,
    };
  }
  if (orderPatterns.test(text)) {
    return {
      intent: 'order',
      sentiment: 'neutral',
      urgency: 'medium',
      escalateToHuman: false,
      escalationReason: null,
    };
  }
  if (menuPatterns.test(text)) {
    return {
      intent: 'menu_enquiry',
      sentiment: 'neutral',
      urgency: 'low',
      escalateToHuman: false,
      escalationReason: null,
    };
  }
  if (feedbackPatterns.test(text)) {
    return {
      intent: 'feedback',
      sentiment: 'positive',
      urgency: 'low',
      escalateToHuman: false,
      escalationReason: null,
    };
  }
  if (enquiryPatterns.test(text)) {
    return {
      intent: 'enquiry',
      sentiment: 'neutral',
      urgency: 'low',
      escalateToHuman: false,
      escalationReason: null,
    };
  }
  return {
    intent: 'general',
    sentiment: 'neutral',
    urgency: 'low',
    escalateToHuman: false,
    escalationReason: null,
  };
}

function buildDeterministicBilingualReply(params: {
  restaurantName: string;
  customerName: string;
  intent: WhatsappIntentType;
  signatureDishes: string[];
}): { replyTamil: string; replyEnglish: string } {
  const name = params.customerName || 'Guest';
  const rest = params.restaurantName || 'Paanagam';
  const dishes =
    params.signatureDishes.length > 0
      ? params.signatureDishes.slice(0, 3).join(', ')
      : 'our freshly prepared South Indian & Chettinad specials';

  switch (params.intent) {
    case 'complaint':
      return {
        replyTamil: `வணக்கம் ${name}, ${rest} உணவகத்தில் உங்களுக்கு ஏற்பட்ட சிரமத்திற்கு மனமார்ந்த வருத்தம் தெரிவிக்கிறோம். எங்கள் மேலாளர் உடனடியாக உங்களைத் தொடர்பு கொண்டு இதற்குத் தீர்வு காண்பார்.`,
        replyEnglish: `Vanakkam ${name}, we sincerely apologize for the inconvenience you experienced at ${rest}. Our restaurant manager has been alerted and will reach out to resolve this for you right away.`,
      };
    case 'reservation':
      return {
        replyTamil: `வணக்கம் ${name}! ${rest} உணவகத்தில் மேசை முன்பதிவு செய்ய விரும்பியதற்கு நன்றி. தயவுசெய்து விருந்தினர்களின் எண்ணிக்கை மற்றும் நேரத்தை உறுதிப்படுத்தவும், உடனடியாக முன்பதிவு செய்கிறோம்.`,
        replyEnglish: `Vanakkam ${name}! Thank you for reaching out to reserve a table at ${rest}. Please confirm the number of guests and your preferred time, and we will confirm your table right away.`,
      };
    case 'menu_enquiry':
      return {
        replyTamil: `வணக்கம் ${name}! ${rest} உணவகத்தின் இன்றைய சிறப்பு உணவுகள்: ${dishes}. எதில் ஆர்டர் அல்லது விவரம் தேவை என்பதைத் தெரிவிக்கவும்!`,
        replyEnglish: `Vanakkam ${name}! Today's highlights at ${rest} include ${dishes}. Let us know which dishes you would like to know more about or order!`,
      };
    case 'order':
      return {
        replyTamil: `வணக்கம் ${name}! ${rest} உணவகத்தில் உங்கள் ஆர்டர் விவரத்திற்கு நன்றி. தயவுசெய்து உங்கள் ஆர்டர் எண் அல்லது விரும்பும் உணவுகளைப் பகிரவும், உடனடியாக நிலையைத் தெரிவிக்கிறோம்.`,
        replyEnglish: `Vanakkam ${name}! Thank you for contacting ${rest} regarding your order. Please share your order details or preferred items and our team will assist you right away.`,
      };
    case 'feedback':
      return {
        replyTamil: `வணக்கம் ${name}! ${rest} உணவகம் குறித்த உங்கள் அன்பான கருத்துகளுக்கு மிக்க நன்றி. மீண்டும் உங்களை வரவேற்க ஆவலுடன் காத்திருக்கிறோம்!`,
        replyEnglish: `Vanakkam ${name}! Thank you so much for your kind feedback about ${rest}. We truly appreciate your support and look forward to welcoming you again soon!`,
      };
    case 'enquiry':
      return {
        replyTamil: `வணக்கம் ${name}! ${rest} உணவகத்தைத் தொடர்பு கொண்டதற்கு நன்றி. எங்கள் குழு உங்கள் கேள்விக்கான முழு விவரங்களை உடனடியாகப் பகிரும். வேறேதும் உதவி வேண்டுமா?`,
        replyEnglish: `Vanakkam ${name}! Thank you for your enquiry with ${rest}. Our hospitality team is happy to help with timings, location, menu, or catering details—please let us know how we can assist!`,
      };
    default:
      return {
        replyTamil: `வணக்கம் ${name}! ${rest} உணவகத்திற்கு உங்களை அன்புடன் வரவேற்கிறோம். இன்று நாங்கள் உங்களுக்கு எவ்வாறு உதவ முடியும்?`,
        replyEnglish: `Vanakkam ${name}! Warm greetings from ${rest}. How can we assist you today with table bookings, menu specials, or takeaway orders?`,
      };
  }
}

export async function analyzeAndDraftWhatsappReply(params: {
  restaurantId: number;
  restaurantName: string;
  ownerUid?: string;
  idToken?: string;
  customerName: string;
  inboundBody: string;
  menuItems?: Array<{ name: string; price?: string; category?: string }>;
  brandContext?: string;
  skipRemoteAi?: boolean;
}): Promise<WhatsappAiSuggestion> {
  const heuristics = classifyWhatsappMessageHeuristics(params.inboundBody);
  const signatureDishes = (params.menuItems || []).map((m) => m.name).filter(Boolean).slice(0, 6);
  const fallbackReplies = buildDeterministicBilingualReply({
    restaurantName: params.restaurantName,
    customerName: params.customerName,
    intent: heuristics.intent,
    signatureDishes,
  });
  const nowIso = new Date().toISOString();

  if (!params.skipRemoteAi && params.ownerUid && params.idToken) {
    try {
      const menuContext =
        (params.menuItems || []).length > 0
          ? params.menuItems!
              .slice(0, 15)
              .map((m) => `${m.name}${m.price ? ` (${m.price})` : ''}`)
              .join(', ')
          : 'Not specified in profile';

      const aiRes = await generateStructuredOutput<{
        intent: WhatsappIntentType;
        sentiment: 'positive' | 'neutral' | 'negative';
        urgency: 'low' | 'medium' | 'high';
        escalateToHuman: boolean;
        escalationReason?: string | null;
        replyTamil: string;
        replyEnglish: string;
      }>({
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        idToken: params.idToken,
        moduleId: 'crm',
        taskType: 'tamil_english_content',
        agentName: 'WhatsApp AI Assistant',
        systemPrompt: [
          `You are the official WhatsApp Customer Assistant for "${params.restaurantName}".`,
          'Classify the customer message intent, sentiment, urgency, and whether it must escalate to a human operator (ALWAYS escalate complaints, refund requests, food safety issues, or negative feedback).',
          'Draft concise, warm, authentic replies in BOTH natural Tamil (Tamil script) AND polite English.',
          'Use ONLY verified restaurant and menu details provided. Never invent prices, discounts, or addresses.',
          'Return strict JSON with keys: intent ("complaint"|"enquiry"|"order"|"feedback"|"menu_enquiry"|"reservation"|"general"), sentiment ("positive"|"neutral"|"negative"), urgency ("low"|"medium"|"high"), escalateToHuman (boolean), escalationReason (string or null), replyTamil (string), replyEnglish (string).',
        ].join(' '),
        userPrompt: [
          `Restaurant: ${params.restaurantName}`,
          `Verified Menu Items: ${menuContext}`,
          params.brandContext ? `Brand Context: ${params.brandContext}` : '',
          `Customer Name: ${params.customerName}`,
          `Customer WhatsApp Message: "${params.inboundBody}"`,
        ]
          .filter(Boolean)
          .join('\n'),
        temperature: 0.4,
        maxTokens: 700,
        validate: (raw: any) => {
          if (!raw || typeof raw !== 'object') throw new Error('Invalid JSON response');
          const validIntents: WhatsappIntentType[] = [
            'complaint',
            'enquiry',
            'order',
            'feedback',
            'menu_enquiry',
            'reservation',
            'general',
          ];
          const intent: WhatsappIntentType = validIntents.includes(raw.intent)
            ? raw.intent
            : heuristics.intent;
          const sentiment: 'positive' | 'neutral' | 'negative' = ['positive', 'neutral', 'negative'].includes(
            raw.sentiment
          )
            ? raw.sentiment
            : heuristics.sentiment;
          const urgency: 'low' | 'medium' | 'high' = ['low', 'medium', 'high'].includes(raw.urgency)
            ? raw.urgency
            : heuristics.urgency;
          const escalateToHuman = Boolean(
            raw.escalateToHuman || intent === 'complaint' || sentiment === 'negative' || heuristics.escalateToHuman
          );
          const replyTamil =
            typeof raw.replyTamil === 'string' && raw.replyTamil.trim().length > 5
              ? raw.replyTamil.trim()
              : fallbackReplies.replyTamil;
          const replyEnglish =
            typeof raw.replyEnglish === 'string' && raw.replyEnglish.trim().length > 5
              ? raw.replyEnglish.trim()
              : fallbackReplies.replyEnglish;
          return {
            intent,
            sentiment,
            urgency,
            escalateToHuman,
            escalationReason: escalateToHuman
              ? String(raw.escalationReason || heuristics.escalationReason || 'Requires human operator review.')
              : null,
            replyTamil,
            replyEnglish,
          };
        },
      });

      return {
        ...aiRes.response,
        provider: aiRes.provider,
        model: aiRes.model,
        source: 'ai_provider',
        approvalStatus: 'pending_approval',
        generatedAt: nowIso,
        approvedAt: null,
      };
    } catch {
      // Fall back cleanly to deterministic bilingual reply grounded in verified restaurant context
    }
  }

  return {
    intent: heuristics.intent,
    sentiment: heuristics.sentiment,
    urgency: heuristics.urgency,
    escalateToHuman: heuristics.escalateToHuman,
    escalationReason: heuristics.escalationReason,
    replyTamil: fallbackReplies.replyTamil,
    replyEnglish: fallbackReplies.replyEnglish,
    provider: 'openrouter',
    model: 'openrouter/free',
    source: 'deterministic_fallback',
    approvalStatus: 'pending_approval',
    generatedAt: nowIso,
    approvedAt: null,
  };
}

// =============================================================================
// CRM INTEGRATION (CREATE OR UPDATE BY NORMALIZED PHONE — NO DUPLICATES)
// =============================================================================

export async function upsertWhatsappCustomerInCrm(params: {
  restaurantId: number;
  customerPhone: string;
  customerName: string;
  waId?: string;
  inboundBody: string;
  intent: WhatsappIntentType;
  escalated: boolean;
  messageAt: string;
  ownerUid?: string;
  idToken?: string;
}): Promise<{
  crmContact: WhatsappCrmContactMirror;
  isNewLead: boolean;
  firestoreCustomerId: number | null;
}> {
  const store = getRestaurantStore(params.restaurantId);
  const normPhone = normalizePhoneDigits(params.customerPhone);
  const nowIso = new Date().toISOString();
  const existingMirror = store.crmContacts[normPhone];
  const isNewLead = !existingMirror;

  const enquiries = existingMirror ? [...existingMirror.enquiries] : [];
  const feedback = existingMirror ? [...existingMirror.feedback] : [];
  const preferences = existingMirror ? [...existingMirror.preferences] : [];

  if (
    (params.intent === 'enquiry' ||
      params.intent === 'menu_enquiry' ||
      params.intent === 'reservation' ||
      params.intent === 'order') &&
    params.inboundBody
  ) {
    const snippet = params.inboundBody.slice(0, 140);
    if (!enquiries.includes(snippet)) {
      enquiries.unshift(snippet);
      if (enquiries.length > 10) enquiries.pop();
    }
  }
  if ((params.intent === 'feedback' || params.intent === 'complaint') && params.inboundBody) {
    const snippet = params.inboundBody.slice(0, 140);
    if (!feedback.includes(snippet)) {
      feedback.unshift(snippet);
      if (feedback.length > 10) feedback.pop();
    }
  }
  if (/veg|vegetarian|jain|spicy|less spicy|tamil|mutton|chicken|seafood|payasam/i.test(params.inboundBody)) {
    const matches = params.inboundBody.match(
      /(vegetarian|jain|less spicy|spicy|mutton|chicken|seafood|payasam|biryani|dosa)/gi
    );
    for (const m of matches || []) {
      const normalizedPref = m.trim().toLowerCase();
      if (normalizedPref && !preferences.includes(normalizedPref)) {
        preferences.push(normalizedPref);
      }
    }
  }

  const nextLeadStatus: WhatsappCrmContactMirror['leadStatus'] = params.escalated
    ? 'needs_attention'
    : existingMirror && existingMirror.messageCount >= 3
      ? 'returning'
      : existingMirror
        ? 'engaged'
        : 'new_lead';

  const nextFollowUpStatus: WhatsappCrmContactMirror['followUpStatus'] =
    params.escalated ||
    params.intent === 'enquiry' ||
    params.intent === 'reservation' ||
    params.intent === 'order'
      ? 'pending'
      : existingMirror?.followUpStatus || 'none';

  const mirror: WhatsappCrmContactMirror = {
    normalizedPhone: normPhone,
    customerId: existingMirror?.customerId || null,
    customerName:
      params.customerName && !params.customerName.startsWith('Customer ')
        ? params.customerName
        : existingMirror?.customerName || params.customerName || `Customer ${normPhone.slice(-4)}`,
    waId: params.waId || existingMirror?.waId || normPhone,
    firstContactAt: existingMirror?.firstContactAt || params.messageAt || nowIso,
    lastContactAt: params.messageAt || nowIso,
    lastInboundAt: params.messageAt || nowIso,
    enquiries,
    feedback,
    preferences: preferences.slice(0, 12),
    leadStatus: nextLeadStatus,
    followUpStatus: nextFollowUpStatus,
    whatsappOptIn: existingMirror?.whatsappOptIn ?? false,
    doNotContact: existingMirror?.doNotContact ?? false,
    messageCount: (existingMirror?.messageCount || 0) + 1,
    escalatedCount: (existingMirror?.escalatedCount || 0) + (params.escalated ? 1 : 0),
    syncedToFirestore: existingMirror?.syncedToFirestore ?? false,
    updatedAt: nowIso,
  };

  let firestoreCustomerId: number | null = mirror.customerId;

  if (params.ownerUid && params.idToken) {
    try {
      const rParent = `restaurants/${params.restaurantId}`;
      const existingCustomers = await queryCollection<Record<string, any>>(
        rParent,
        'customers',
        [
          { field: 'ownerUid', op: 'EQUAL', value: params.ownerUid },
          { field: 'normalizedPhone', op: 'EQUAL', value: normPhone },
        ],
        params.idToken
      ).catch(() => []);

      const existingDoc = existingCustomers[0] || null;

      if (existingDoc && Number(existingDoc.id) > 0) {
        firestoreCustomerId = Number(existingDoc.id);
        const existingTags = Array.isArray(existingDoc.tags) ? existingDoc.tags.map(String) : [];
        const tagSet = new Set<string>(existingTags);
        tagSet.add('whatsapp_contact');
        if (params.intent === 'enquiry' || params.intent === 'menu_enquiry') tagSet.add('whatsapp_enquiry');
        if (params.intent === 'reservation') tagSet.add('table_booking');
        if (params.escalated) tagSet.add('complaint_escalated');

        const noteLine = `[WA ${nowIso.slice(0, 10)}] (${params.intent}) ${params.inboundBody.slice(0, 180)}`;
        const prevNotes = String(existingDoc.notes || '').trim();
        const combinedNotes = [noteLine, prevNotes].filter(Boolean).join('\n').slice(0, 1950);

        await patchDoc(
          `${rParent}/customers/${firestoreCustomerId}`,
          {
            fullName:
              mirror.customerName && !mirror.customerName.startsWith('Customer ')
                ? mirror.customerName.slice(0, 160)
                : existingDoc.fullName,
            lastVisitAt: mirror.lastContactAt,
            tags: Array.from(tagSet).slice(0, 30),
            dietaryPreferences: Array.from(
              new Set([...(Array.isArray(existingDoc.dietaryPreferences) ? existingDoc.dietaryPreferences : []), ...mirror.preferences])
            ).slice(0, 20),
            notes: combinedNotes,
            updatedAt: nowIso,
          },
          params.idToken
        ).catch(() => {});

        // Read existing communicationPreferences so opt-in flag stays authoritative
        const prefs = await queryCollection<Record<string, any>>(
          rParent,
          'communicationPreferences',
          [
            { field: 'ownerUid', op: 'EQUAL', value: params.ownerUid },
            { field: 'customerId', op: 'EQUAL', value: firestoreCustomerId },
          ],
          params.idToken
        ).catch(() => []);
        if (prefs[0]) {
          mirror.whatsappOptIn = Boolean(prefs[0].whatsappOptIn);
          mirror.doNotContact = Boolean(prefs[0].doNotContact);
        }
      } else {
        // Create single deduplicated CRM customer + identity + preferences (opt-in defaults false!)
        const newCustomerId = nextNumericId();
        firestoreCustomerId = newCustomerId;
        const tags = ['whatsapp_contact', `lead_${nextLeadStatus}`];
        if (params.escalated) tags.push('complaint_escalated');

        await setDoc(
          `${rParent}/customers/${newCustomerId}`,
          {
            id: newCustomerId,
            restaurantId: params.restaurantId,
            ownerUid: params.ownerUid,
            fullName: mirror.customerName.slice(0, 160),
            phone: `+${normPhone}`,
            normalizedPhone: normPhone,
            email: null,
            normalizedEmail: null,
            preferredLanguage: 'bilingual',
            source: 'whatsapp',
            posCustomerRef: null,
            birthday: null,
            anniversary: null,
            dietaryPreferences: mirror.preferences.slice(0, 20),
            favouriteItems: [],
            tags: tags.slice(0, 30),
            notes: `[WA ${nowIso.slice(0, 10)}] (${params.intent}) ${params.inboundBody.slice(0, 180)}`,
            visitsCount: 0,
            totalSpend: 0,
            avgOrderValue: 0,
            lastVisitAt: mirror.lastContactAt,
            firstVisitAt: mirror.firstContactAt,
            status: 'active',
            erasedAt: null,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          params.idToken
        );

        const identityId = nextNumericId();
        await setDoc(
          `${rParent}/customerIdentities/${identityId}`,
          {
            id: identityId,
            restaurantId: params.restaurantId,
            ownerUid: params.ownerUid,
            customerId: newCustomerId,
            identityType: 'phone',
            normalizedValue: normPhone,
            createdAt: nowIso,
          },
          params.idToken
        ).catch(() => {});

        const prefId = nextNumericId();
        await setDoc(
          `${rParent}/communicationPreferences/${prefId}`,
          {
            id: prefId,
            restaurantId: params.restaurantId,
            ownerUid: params.ownerUid,
            customerId: newCustomerId,
            whatsappOptIn: false,
            smsOptIn: false,
            emailOptIn: false,
            doNotContact: false,
            preferredLanguage: 'bilingual',
            updatedAt: nowIso,
          },
          params.idToken
        ).catch(() => {});
      }

      if (firestoreCustomerId) {
        const actId = nextNumericId();
        await setDoc(
          `${rParent}/customerActivities/${actId}`,
          {
            id: actId,
            restaurantId: params.restaurantId,
            ownerUid: params.ownerUid,
            customerId: firestoreCustomerId,
            activityType: params.escalated ? 'whatsapp_complaint_escalated' : 'whatsapp_message_received',
            summary: `WhatsApp (${params.intent}): ${params.inboundBody.slice(0, 420)}`,
            metadata: {
              channel: 'whatsapp',
              intent: params.intent,
              escalated: params.escalated,
              leadStatus: mirror.leadStatus,
              followUpStatus: mirror.followUpStatus,
            },
            createdAt: nowIso,
          },
          params.idToken
        ).catch(() => {});
        mirror.customerId = firestoreCustomerId;
        mirror.syncedToFirestore = true;
      }
    } catch (crmErr) {
      console.warn('WhatsApp CRM Firestore sync warning:', crmErr);
    }
  }

  store.crmContacts[normPhone] = mirror;
  schedulePersist();
  emitRealtime({
    restaurantId: params.restaurantId,
    type: 'whatsapp:crm',
    payload: { crmContact: mirror, isNewLead },
  });

  return { crmContact: mirror, isNewLead, firestoreCustomerId };
}

// =============================================================================
// AUTOMATION ENGINE (7 CONFIGURABLE TRIGGERS, OPT-IN ENFORCED)
// =============================================================================

async function evaluateWhatsappAutomations(params: {
  restaurantId: number;
  message: WhatsappMessageRecord;
  suggestion: WhatsappAiSuggestion;
  isNewLead: boolean;
  ownerUid?: string;
  idToken?: string;
}): Promise<WhatsappAutomationTriggerKey[]> {
  const store = getRestaurantStore(params.restaurantId);
  const matchedTriggers = new Set<WhatsappAutomationTriggerKey>(['new_customer_message']);
  if (params.isNewLead) matchedTriggers.add('new_lead');
  if (
    params.suggestion.intent === 'enquiry' ||
    params.suggestion.intent === 'menu_enquiry' ||
    params.suggestion.intent === 'reservation' ||
    params.suggestion.intent === 'order'
  ) {
    matchedTriggers.add('new_enquiry');
    matchedTriggers.add('follow_up_due');
  }
  if (params.suggestion.sentiment === 'negative') {
    matchedTriggers.add('negative_feedback');
  }
  if (params.suggestion.intent === 'complaint' || params.suggestion.escalateToHuman) {
    matchedTriggers.add('customer_complaint');
  }

  const fired: WhatsappAutomationTriggerKey[] = [];
  const nowIso = new Date().toISOString();

  for (const rule of store.automations) {
    if (!rule.enabled || !matchedTriggers.has(rule.trigger)) continue;
    rule.triggerCount += 1;
    rule.lastTriggeredAt = nowIso;
    fired.push(rule.trigger);

    if (rule.actions.notifyOperator && params.ownerUid && params.idToken) {
      const notifId = nextNumericId();
      const title =
        rule.trigger === 'customer_complaint'
          ? `Urgent WhatsApp Complaint — ${params.message.customerName}`
          : rule.trigger === 'negative_feedback'
            ? `Negative WhatsApp Feedback — ${params.message.customerName}`
            : `WhatsApp ${rule.label} — ${params.message.customerName}`;
      await setDoc(
        `restaurants/${params.restaurantId}/notifications/${notifId}`,
        {
          id: notifId,
          restaurantId: params.restaurantId,
          ownerUid: params.ownerUid,
          type: rule.trigger === 'customer_complaint' ? 'whatsapp_escalation' : 'whatsapp_inbox',
          title: title.slice(0, 240),
          message: `${params.message.body.slice(0, 240)} (+${params.message.customerPhone})`,
          isRead: false,
          targetModule: 'whatsapp',
          createdAt: nowIso,
        },
        params.idToken
      ).catch(() => {});
    }
  }

  if (fired.length > 0) {
    schedulePersist();
    emitRealtime({
      restaurantId: params.restaurantId,
      type: 'whatsapp:automation',
      payload: {
        messageId: params.message.id,
        customerPhone: params.message.customerPhone,
        firedTriggers: fired,
      },
    });
  }

  return fired;
}

// =============================================================================
// INBOUND WEBHOOK ASYNC PROCESSOR (IDEMPOTENT BY WAMID)
// =============================================================================

export interface ProcessWebhookResult {
  processedMessages: WhatsappMessageRecord[];
  duplicateWamids: string[];
  updatedStatuses: Array<{ wamid: string; status: WhatsappMessageStatus; matched: boolean }>;
  firedAutomations: WhatsappAutomationTriggerKey[];
}

export async function processMetaWebhookPayload(params: {
  restaurantId: number;
  restaurantName: string;
  rawPayload: any;
  ownerUid?: string;
  idToken?: string;
  menuItems?: Array<{ name: string; price?: string; category?: string }>;
  skipRemoteAi?: boolean;
  onAutoReplyDispatch?: (msg: WhatsappMessageRecord, suggestion: WhatsappAiSuggestion) => Promise<void>;
}): Promise<ProcessWebhookResult> {
  const store = getRestaurantStore(params.restaurantId);
  const parsed: ParsedMetaWebhookPayload = parseMetaWebhookPayload(params.rawPayload || {});
  const nowIso = new Date().toISOString();

  store.health.lastWebhookEventAt = nowIso;
  if (parsed.webhookFields.length > 0) {
    store.health.webhookSubscribed = true;
    store.health.webhookFields = Array.from(
      new Set([...store.health.webhookFields, ...parsed.webhookFields])
    );
  }
  if (parsed.phoneNumberIds[0] && parsed.phoneNumberIds[0] !== 'automated_probe_sandbox_test') {
    store.health.phoneNumberId = parsed.phoneNumberIds[0];
  }

  const processedMessages: WhatsappMessageRecord[] = [];
  const duplicateWamids: string[] = [];
  const updatedStatuses: Array<{ wamid: string; status: WhatsappMessageStatus; matched: boolean }> = [];
  const firedAutomations: WhatsappAutomationTriggerKey[] = [];

  // 1. Process inbound messages with strict WAMID idempotency
  for (const inbound of parsed.messages) {
    const isProbe =
      inbound.phoneNumberId === 'automated_probe_sandbox_test' ||
      String(inbound.wamid || '').startsWith('wamid.probe_');
    if (isProbe) continue;

    if (inbound.wamid && store.processedWamids[inbound.wamid]) {
      duplicateWamids.push(inbound.wamid);
      continue;
    }

    try {
      const suggestion = await analyzeAndDraftWhatsappReply({
        restaurantId: params.restaurantId,
        restaurantName: params.restaurantName,
        ownerUid: params.ownerUid,
        idToken: params.idToken,
        customerName: inbound.customerName,
        inboundBody: inbound.body,
        menuItems: params.menuItems,
        skipRemoteAi: params.skipRemoteAi,
      });

      const crmResult = await upsertWhatsappCustomerInCrm({
        restaurantId: params.restaurantId,
        customerPhone: inbound.customerPhone,
        customerName: inbound.customerName,
        waId: inbound.waId,
        inboundBody: inbound.body,
        intent: suggestion.intent,
        escalated: suggestion.escalateToHuman,
        messageAt: inbound.timestamp,
        ownerUid: params.ownerUid,
        idToken: params.idToken,
      });

      const msgId = nextNumericId();
      const record = buildWhatsappMessageRecord({
        id: msgId,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid || 'webhook_system',
        customerPhone: inbound.customerPhone,
        customerName: crmResult.crmContact.customerName || inbound.customerName,
        waId: inbound.waId,
        direction: 'inbound',
        messageType: inbound.messageType,
        body: inbound.body,
        wamid: inbound.wamid,
        deliveryMode: 'meta_webhook',
        status: 'received',
        mediaMetadata: inbound.mediaMetadata || null,
        readByOperator: false,
        customerId: crmResult.firestoreCustomerId,
        aiSuggestion: suggestion,
        intent: suggestion.intent,
        escalated: suggestion.escalateToHuman,
        createdAt: inbound.timestamp,
      });

      // Persist in local store immediately (with wamid idempotency index)
      store.messages.push(record);
      if (record.wamid) {
        store.processedWamids[record.wamid] = record.id;
      }
      store.health.lastIncomingMessageAt = record.createdAt;
      recomputeDeliveryStats(store);

      // Persist to Firestore if authenticated owner session is available
      if (params.ownerUid && params.idToken) {
        await setDoc(
          `restaurants/${params.restaurantId}/whatsappMessages/${record.id}`,
          record,
          params.idToken
        ).catch((err) => {
          console.warn('Firestore inbound WhatsApp write warning:', err);
        });
      }

      const triggers = await evaluateWhatsappAutomations({
        restaurantId: params.restaurantId,
        message: record,
        suggestion,
        isNewLead: crmResult.isNewLead,
        ownerUid: params.ownerUid,
        idToken: params.idToken,
      });
      firedAutomations.push(...triggers);

      emitRealtime({
        restaurantId: params.restaurantId,
        type: 'whatsapp:message',
        payload: { message: record },
      });
      emitRealtime({
        restaurantId: params.restaurantId,
        type: 'whatsapp:suggestion',
        payload: {
          messageId: record.id,
          customerPhone: record.customerPhone,
          suggestion,
        },
      });

      // Optional auto-reply dispatch (NEVER for complaints / escalated messages!)
      if (params.onAutoReplyDispatch && !suggestion.escalateToHuman) {
        await params.onAutoReplyDispatch(record, suggestion).catch((err) => {
          console.warn('Auto-reply dispatch callback warning:', err);
        });
      }

      processedMessages.push(record);
    } catch (err: any) {
      recordDeadLetter(
        params.restaurantId,
        'webhook_inbound',
        err?.message || 'Inbound message processing failed',
        {
          wamid: inbound.wamid,
          customerPhone: inbound.customerPhone,
          messageType: inbound.messageType,
          body: inbound.body.slice(0, 200),
        }
      );
    }
  }

  // 2. Process delivery status updates (sent -> delivered -> read / failed)
  for (const st of parsed.statuses) {
    const matched = await applyDeliveryStatusUpdate({
      restaurantId: params.restaurantId,
      statusUpdate: st,
      ownerUid: params.ownerUid,
      idToken: params.idToken,
    });
    updatedStatuses.push({ wamid: st.wamid, status: st.status, matched });
  }

  schedulePersist();
  emitRealtime({
    restaurantId: params.restaurantId,
    type: 'whatsapp:health',
    payload: { health: store.health },
  });

  return {
    processedMessages,
    duplicateWamids,
    updatedStatuses,
    firedAutomations: Array.from(new Set(firedAutomations)),
  };
}

export async function applyDeliveryStatusUpdate(params: {
  restaurantId: number;
  statusUpdate: ParsedWebhookStatusUpdate;
  ownerUid?: string;
  idToken?: string;
}): Promise<boolean> {
  const store = getRestaurantStore(params.restaurantId);
  const { wamid, status, timestamp, errorCode, errorTitle, errorMessage } = params.statusUpdate;
  const matchesLocal=store.messages.filter(m=>m.wamid===wamid);
  if(matchesLocal.length>1)return false;
  const target=matchesLocal[0];
  const correlated=(m:WhatsappMessageRecord)=>m.direction==='outbound' &&
    (!params.ownerUid||m.ownerUid===params.ownerUid) &&
    Number(m.restaurantId)===params.restaurantId &&
    !!normalizePhoneDigits(params.statusUpdate.recipientPhone)&&
    normalizePhoneDigits(m.customerPhone)===normalizePhoneDigits(params.statusUpdate.recipientPhone);
  const errSummary =
    status === 'failed'
      ? [errorCode ? `Code ${errorCode}` : '', errorTitle, errorMessage]
          .filter(Boolean)
          .join(': ') || 'Message delivery failed'
      : null;

  if (target) {
    if(!correlated(target))return false;
    // Provider callbacks never downgrade delivered/read, revive failed or mutate inbound.
    if (target.direction==='outbound' && canAdvanceWhatsappDelivery(target.status,status)) {
      target.status = status;
      target.statusUpdatedAt = timestamp;
      if (errSummary) {
        target.statusError = redactWhatsappSecretString(errSummary).slice(0, 500);
        recordApiError(params.restaurantId, 'webhook_delivery_status', null, errorCode ?? null, errSummary);
      }else target.statusError=null;
      recomputeDeliveryStats(store);
      schedulePersist();

      if (params.ownerUid && params.idToken) {
        await patchDoc(
          `restaurants/${params.restaurantId}/whatsappMessages/${target.id}`,
          {
            status: target.status,
            statusUpdatedAt: target.statusUpdatedAt,
            statusError:target.statusError??null,
          },
          params.idToken
        ).catch(() => {});
      }

      emitRealtime({
        restaurantId: params.restaurantId,
        type: 'whatsapp:status',
        payload: {
          messageId: target.id,
          wamid,
          customerPhone: target.customerPhone,
          status: target.status,
          statusError: target.statusError || null,
          statusUpdatedAt: target.statusUpdatedAt,
        },
      });
    }
    return true;
  }

  // Also attempt Firestore lookup by wamid if message wasn't in local store cache
  if (params.ownerUid && params.idToken) {
    const matches = await queryCollection<WhatsappMessageRecord>(
      `restaurants/${params.restaurantId}`,
      'whatsappMessages',
      [
        { field: 'ownerUid', op: 'EQUAL', value: params.ownerUid },
        { field: 'wamid', op: 'EQUAL', value: wamid },
      ],
      params.idToken
    ).catch(() => []);
    if(matches.length!==1||!correlated(matches[0]))return false;
    if (matches[0]) {
      if(!canAdvanceWhatsappDelivery(matches[0].status,status))return true;
      await patchDoc(
        `restaurants/${params.restaurantId}/whatsappMessages/${matches[0].id}`,
        {
          status,
          statusUpdatedAt: timestamp,
          statusError:errSummary?redactWhatsappSecretString(errSummary).slice(0,500):null,
        },
        params.idToken
      ).catch(() => {});
      emitRealtime({
        restaurantId: params.restaurantId,
        type: 'whatsapp:status',
        payload: {
          messageId: matches[0].id,
          wamid,
          customerPhone: matches[0].customerPhone,
          status,
          statusError: errSummary?redactWhatsappSecretString(errSummary).slice(0,500):null,
          statusUpdatedAt: timestamp,
        },
      });
      return true;
    }
  }

  return false;
}

// =============================================================================
// OUTBOUND MESSAGING SERVICE (24H WINDOW, OPT-IN, RETRIES, IDEMPOTENCY)
// =============================================================================

export interface DispatchOutboundParams {
  requireReceiptSafety?: boolean;
  restaurantId: number;
  ownerUid: string;
  idToken?: string;
  phoneNumberId: string;
  accessToken: string | null;
  recipientPhone: string;
  customerName?: string;
  mode: WhatsappOutboundMode;
  messageText?: string;
  templateName?: string;
  languageCode?: string;
  templateComponents?: any[];
  mediaUrl?: string;
  mediaId?: string;
  caption?: string;
  filename?: string;
  interactiveHeader?: string;
  interactiveFooter?: string;
  buttons?: WhatsappInteractiveButton[];
  listButtonText?: string;
  listSections?: WhatsappInteractiveListSection[];
  isPromotional?: boolean;
  forceSandbox?: boolean;
  bypass24HourWindowCheck?: boolean;
  idempotencyKey?: string;
  approvedSuggestionMessageId?: number;
  fetchImpl?: typeof fetch;
}

export interface DispatchOutboundResult {
  sent: boolean;
  deduplicated: boolean;
  deliveryMode: WhatsappDeliveryMode;
  message: WhatsappMessageRecord;
  warning?: string;
  errorCode?: string;
}

function mapOutboundModeToMessageType(mode: WhatsappOutboundMode): WhatsappMessageType {
  if (mode === 'interactive_buttons' || mode === 'interactive_list') return 'interactive';
  return mode;
}

function summarizeOutboundBody(params: DispatchOutboundParams): string {
  if (params.mode === 'template') {
    return params.messageText?.trim()
      ? params.messageText.trim()
      : `[Template: ${params.templateName || 'hello_world'} (${params.languageCode || 'en_US'})]`;
  }
  if (params.mode === 'image' || params.mode === 'video' || params.mode === 'document' || params.mode === 'audio') {
    const label =
      params.mode === 'document' && params.filename
        ? `[Document: ${params.filename}]`
        : `[${params.mode.charAt(0).toUpperCase() + params.mode.slice(1)}]`;
    const extra = (params.caption || params.messageText || '').trim();
    return extra ? `${label} ${extra}` : label;
  }
  if (params.mode === 'interactive_buttons') {
    const btnNames = (params.buttons || []).map((b) => b.title).filter(Boolean).join(' | ');
    return `${(params.messageText || 'Interactive options').trim()}${btnNames ? ` [${btnNames}]` : ''}`;
  }
  if (params.mode === 'interactive_list') {
    return `${(params.messageText || 'Interactive menu').trim()} [${params.listButtonText || 'View Options'}]`;
  }
  return String(params.messageText || '').trim();
}

export async function dispatchWhatsappOutboundMessage(
  params: DispatchOutboundParams
): Promise<DispatchOutboundResult> {
  const store = getRestaurantStore(params.restaurantId);
  const normPhone = normalizePhoneDigits(params.recipientPhone);
  const nowIso = new Date().toISOString();

  // 1. Outbound send idempotency check
  if (params.idempotencyKey && store.outboundIdempotency[params.idempotencyKey]) {
    const existingId = store.outboundIdempotency[params.idempotencyKey];
    const existingMsg = store.messages.find((m) => m.id === existingId);
    if (existingMsg && (!params.requireReceiptSafety || existingMsg.deliveryMode === 'meta_cloud_api')) {
      return {
        sent: true,
        deduplicated: true,
        deliveryMode: existingMsg.deliveryMode,
        message: existingMsg,
      };
    }
  }

  // 2. Enforce opt-in consent for promotional outreach
  const crmContact = store.crmContacts[normPhone] || null;
  if (params.isPromotional) {
    if (crmContact?.doNotContact || !crmContact?.whatsappOptIn) {
      const err: any = new Error(
        'Promotional WhatsApp message blocked: customer has not granted explicit WhatsApp marketing opt-in consent (or has Do-Not-Contact enabled).'
      );
      err.statusCode = 403;
      err.code = 'OPT_IN_REQUIRED';
      throw err;
    }
  }

  // 3. Enforce 24-hour customer service window for non-template live messages
  const inboundMessagesForPhone = store.messages
    .filter((m) => m.customerPhone === normPhone && m.direction === 'inbound')
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const lastInboundAt = inboundMessagesForPhone[0]?.createdAt || crmContact?.lastInboundAt || null;
  const serviceWindow = evaluate24HourServiceWindow(lastInboundAt);

  if (
    !params.bypass24HourWindowCheck &&
    !params.forceSandbox &&
    params.mode !== 'template' &&
    !serviceWindow.isOpen &&
    params.accessToken
  ) {
    const err: any = new Error(
      'The 24-hour WhatsApp customer service window is closed for this contact. Send an approved WhatsApp Template message to re-open the conversation.'
    );
    err.statusCode = 422;
    err.code = 'WINDOW_EXPIRED_TEMPLATE_REQUIRED';
    throw err;
  }

  const effectivePhoneId = String(params.phoneNumberId || DEFAULT_WHATSAPP_PHONE_NUMBER_ID).trim();
  const graphPayload = buildMetaGraphMessagePayload({
    recipientPhone: normPhone,
    mode: params.mode,
    templateName: params.templateName,
    languageCode: params.languageCode,
    templateComponents: params.templateComponents,
    messageText: params.messageText,
    mediaUrl: params.mediaUrl,
    mediaId: params.mediaId,
    caption: params.caption,
    filename: params.filename,
    interactiveHeader: params.interactiveHeader,
    interactiveFooter: params.interactiveFooter,
    buttons: params.buttons,
    listButtonText: params.listButtonText,
    listSections: params.listSections,
  });

  let wamid = '';
  let deliveryMode: WhatsappDeliveryMode = 'meta_cloud_api';
  let status: WhatsappMessageStatus = 'sent';
  let statusError: string | null = null;
  let warning: string | undefined;

  const allowUnitTestSandbox =
    params.forceSandbox === true && process.env.NODE_ENV === 'test';

  if (allowUnitTestSandbox) {
    wamid = `wamid.sandbox_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    deliveryMode = 'inbox_sandbox';
    status = 'sandbox_queued';
  } else if (!effectivePhoneId || !params.accessToken) {
    const err: any = new Error(
      'WhatsApp Cloud API credentials are not configured. Save your System User Access Token and Phone Number ID in Connectivity Settings to send live WhatsApp messages.'
    );
    err.statusCode = 422;
    err.code = 'WHATSAPP_CREDENTIALS_REQUIRED';
    throw err;
  } else {
    const fetcher = params.fetchImpl || fetch;
    const apiVersion = resolveWhatsappGraphApiVersion(process.env);
    const url = `https://graph.facebook.com/${apiVersion}/${encodeURIComponent(effectivePhoneId)}/messages`;
    const maxAttempts = params.requireReceiptSafety ? 1 : 3;
    let lastHttpStatus: number | null = null;
    let lastErrorText = '';
    let lastMetaCode: number | null = null;
    let succeeded = false;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await fetcher(url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${params.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(graphPayload),
          signal: params.requireReceiptSafety ? AbortSignal.timeout(12_000) : undefined,
        });
        lastHttpStatus = res.status;
        const json: any = await res.json().catch(() => ({}));
        if (res.ok && json?.messages?.[0]?.id) {
          wamid = String(json.messages[0].id);
          deliveryMode = 'meta_cloud_api';
          status = 'sent';
          succeeded = true;
          break;
        }
        lastMetaCode = typeof json?.error?.code === 'number' ? json.error.code : null;
        lastErrorText = String(json?.error?.message || `Meta Graph API HTTP ${res.status}`);

        const retryable = res.status === 429 || res.status >= 500;
        if (!retryable || attempt === maxAttempts) {
          break;
        }
        await new Promise((r) => setTimeout(r, 250 * Math.pow(2, attempt - 1)));
      } catch (netErr: any) {
        lastErrorText = netErr?.message || 'Network failure contacting Meta Graph API';
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 250 * Math.pow(2, attempt - 1)));
        }
      }
    }

    if (!succeeded) {
      const redactedErr = redactWhatsappSecretString(lastErrorText);
      recordApiError(params.restaurantId, 'send_message', lastHttpStatus, lastMetaCode, redactedErr);
      recordDeadLetter(params.restaurantId, 'outbound_send', redactedErr, {
        recipientPhone: normPhone,
        mode: params.mode,
        bodyPreview: summarizeOutboundBody(params).slice(0, 160),
      });

      const isAuthErr =
        lastHttpStatus === 401 ||
        lastHttpStatus === 403 ||
        lastMetaCode === 190 ||
        /auth|token|oauth|permission/i.test(redactedErr);

      const err: any = new Error(
        isAuthErr
          ? `Meta WhatsApp Cloud API authentication failed (${redactedErr}). Renew your System User Access Token in Channel Connections.`
          : `Meta WhatsApp Cloud API rejected outbound message (${redactedErr}).`
      );
      err.statusCode = isAuthErr ? 502 : lastHttpStatus && lastHttpStatus >= 400 ? lastHttpStatus : 502;
      err.code = isAuthErr ? 'META_CLOUD_API_AUTH_ERROR' : 'META_CLOUD_API_ERROR';
      err.providerStatus = lastHttpStatus;
      throw err;
    }
  }

  const mediaMetadata: WhatsappMediaMetadata | null =
    params.mediaUrl || params.mediaId || params.filename
      ? {
          mediaId: params.mediaId || null,
          mediaUrl: params.mediaUrl || null,
          filename: params.filename || null,
          caption: params.caption || null,
        }
      : null;

  const msgId = nextNumericId();
  const record = buildWhatsappMessageRecord({
    id: msgId,
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    customerPhone: normPhone,
    customerName: params.customerName || crmContact?.customerName || `Customer ${normPhone.slice(-4)}`,
    waId: normPhone,
    direction: 'outbound',
    messageType: mapOutboundModeToMessageType(params.mode),
    body: summarizeOutboundBody(params),
    wamid,
    deliveryMode,
    status,
    statusError,
    statusUpdatedAt: nowIso,
    mediaMetadata,
    readByOperator: true,
    customerId: crmContact?.customerId || null,
    idempotencyKey: params.idempotencyKey || null,
    createdAt: nowIso,
  });

  store.messages.push(record);
  if (record.wamid) {
    store.processedWamids[record.wamid] = record.id;
  }
  if (params.idempotencyKey) {
    store.outboundIdempotency[params.idempotencyKey] = record.id;
  }
  if (deliveryMode === 'meta_cloud_api') {
    store.health.lastOutgoingMessageAt = nowIso;
  }
  recomputeDeliveryStats(store);

  // Mark approved AI suggestion if this send approved an AI draft
  if (params.approvedSuggestionMessageId) {
    const inboundTarget = store.messages.find((m) => m.id === params.approvedSuggestionMessageId);
    if (inboundTarget && inboundTarget.aiSuggestion) {
      inboundTarget.aiSuggestion = {
        ...inboundTarget.aiSuggestion,
        approvalStatus: 'approved_sent',
        approvedAt: nowIso,
      };
      inboundTarget.repliedAt = nowIso;
      inboundTarget.readByOperator = true;
      if (params.idToken) {
        await patchDoc(
          `restaurants/${params.restaurantId}/whatsappMessages/${inboundTarget.id}`,
          {
            aiSuggestion: inboundTarget.aiSuggestion,
            repliedAt: nowIso,
            readByOperator: true,
          },
          params.idToken
        ).catch(() => {});
      }
    }
  }

  // Update CRM follow-up status on reply
  if (crmContact) {
    crmContact.lastContactAt = nowIso;
    if (crmContact.followUpStatus === 'pending') {
      crmContact.followUpStatus = 'completed';
    }
    crmContact.updatedAt = nowIso;
  }

  if (params.idToken) {
    await setDoc(
      `restaurants/${params.restaurantId}/whatsappMessages/${record.id}`,
      record,
      params.idToken
    ).catch((err) => {
      console.warn('Firestore outbound WhatsApp write warning:', err);
    });
  }

  schedulePersist();
  emitRealtime({
    restaurantId: params.restaurantId,
    type: 'whatsapp:message',
    payload: { message: record },
  });
  emitRealtime({
    restaurantId: params.restaurantId,
    type: 'whatsapp:health',
    payload: { health: store.health },
  });

  return {
    sent: true,
    deduplicated: false,
    deliveryMode,
    message: record,
    warning,
  };
}

export async function recordExternalCloudOutboundReply(params: {
  restaurantId: number;
  ownerUid?: string;
  idToken?: string;
  customerPhone: string;
  customerName?: string | null;
  body: string;
  wamid: string | null;
  createdAt?: string;
}): Promise<WhatsappMessageRecord | null> {
  const store = getRestaurantStore(params.restaurantId);
  const cleanWamid = params.wamid ? String(params.wamid).trim() : null;
  if (cleanWamid && store.processedWamids[cleanWamid]) {
    return store.messages.find((m) => m.wamid === cleanWamid) || null;
  }

  const normalizedPhone = normalizePhoneDigits(params.customerPhone);
  if (normalizedPhone.length < 8) return null;

  const nowIso = params.createdAt || new Date().toISOString();
  const crmContact = store.crmContacts[normalizedPhone];
  const record = buildWhatsappMessageRecord({
    id: nextNumericId(),
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid || 'webhook_system',
    customerPhone: normalizedPhone,
    customerName: String(params.customerName || crmContact?.customerName || 'Guest').trim(),
    waId: normalizedPhone,
    direction: 'outbound',
    messageType: 'text',
    body: String(params.body || '').trim().slice(0, 4096),
    wamid: cleanWamid,
    deliveryMode: 'meta_cloud_api',
    status: 'sent',
    readByOperator: true,
    customerId: crmContact?.customerId ?? null,
    createdAt: nowIso,
  });

  store.messages.push(record);
  if (record.wamid) {
    store.processedWamids[record.wamid] = record.id;
  }
  store.health.lastOutgoingMessageAt = nowIso;
  recomputeDeliveryStats(store);

  if (crmContact) {
    crmContact.lastContactAt = nowIso;
    if (crmContact.followUpStatus === 'pending') {
      crmContact.followUpStatus = 'completed';
    }
    crmContact.updatedAt = nowIso;
  }

  if (params.ownerUid && params.idToken) {
    await setDoc(
      `restaurants/${params.restaurantId}/whatsappMessages/${record.id}`,
      record,
      params.idToken
    ).catch((err) => {
      console.warn('Firestore external outbound WhatsApp write warning:', err);
    });
  }

  schedulePersist();
  emitRealtime({
    restaurantId: params.restaurantId,
    type: 'whatsapp:message',
    payload: { message: record },
  });
  emitRealtime({
    restaurantId: params.restaurantId,
    type: 'whatsapp:health',
    payload: { health: store.health },
  });

  return record;
}

// =============================================================================
// SECURE SERVER-SIDE MEDIA DOWNLOAD PROXY
// =============================================================================

export async function fetchWhatsappMediaBinary(params: {
  mediaId: string;
  accessToken: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  buffer: Buffer;
  contentType: string;
  fileSize?: number;
}> {
  const fetcher = params.fetchImpl || fetch;
  const apiVersion = resolveWhatsappGraphApiVersion(process.env);
  const metaRes = await fetcher(
    `https://graph.facebook.com/${apiVersion}/${encodeURIComponent(params.mediaId)}`,
    {
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
      },
    }
  );
  const metaJson: any = await metaRes.json().catch(() => ({}));
  if (!metaRes.ok || !metaJson?.url) {
    throw new Error(
      redactWhatsappSecretString(
        metaJson?.error?.message || `Failed to fetch WhatsApp media metadata (HTTP ${metaRes.status}).`
      )
    );
  }

  const binRes = await fetcher(String(metaJson.url), {
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
    },
  });
  if (!binRes.ok) {
    throw new Error(`Failed to download WhatsApp media binary (HTTP ${binRes.status}).`);
  }
  const arrBuf = await binRes.arrayBuffer();
  return {
    buffer: Buffer.from(arrBuf),
    contentType: String(metaJson.mime_type || binRes.headers.get('content-type') || 'application/octet-stream'),
    fileSize: typeof metaJson.file_size === 'number' ? metaJson.file_size : arrBuf.byteLength,
  };
}

// =============================================================================
// INBOX READ, MERGE, MARK READ, HEALTH & AUTOMATION ACCESSORS
// =============================================================================

export function mergeMessagesWithStore(
  restaurantId: number,
  firestoreMessages: WhatsappMessageRecord[]
): WhatsappMessageRecord[] {
  const store = getRestaurantStore(restaurantId);
  const byKey = new Map<string, WhatsappMessageRecord>();

  const isTestMessage = (m: WhatsappMessageRecord) => {
    const wamid = String(m?.wamid || '');
    return (
      m?.deliveryMode === 'simulated_inbound' ||
      m?.customerName === 'Automated Probe' ||
      wamid.startsWith('wamid.probe_') ||
      wamid.startsWith('wamid.sim_')
    );
  };

  // Load Firestore records first
  for (const m of firestoreMessages) {
    if (isTestMessage(m)) {
      continue;
    }
    const key = m.wamid ? `wamid:${m.wamid}` : `id:${m.id}`;
    byKey.set(key, m);
  }

  // Merge local persistent store (preserving latest status updates, AI suggestions, and webhook-ingested messages)
  for (const local of store.messages) {
    if (isTestMessage(local)) {
      continue;
    }
    const key = local.wamid ? `wamid:${local.wamid}` : `id:${local.id}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, local);
    } else {
      if(existing.direction!==local.direction)continue;
      const mergedStatus=mergeWhatsappDelivery(existing.status,local.status);
      const statusEvidence=mergedStatus===existing.status?existing:local;
      byKey.set(key, {
        ...existing,
        ...local,
        id: existing.id,
        status: mergedStatus,
        statusUpdatedAt:statusEvidence.statusUpdatedAt,
        statusError:mergedStatus==='failed'?statusEvidence.statusError:null,
        aiSuggestion: local.aiSuggestion || existing.aiSuggestion || null,
        mediaMetadata: local.mediaMetadata || existing.mediaMetadata || null,
        readByOperator: Boolean(local.readByOperator || existing.readByOperator),
      });
    }
  }

  return Array.from(byKey.values()).sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
  );
}

export function buildWhatsappInboxPayload(params: {
  restaurantId: number;
  firestoreMessages?: WhatsappMessageRecord[];
}): {
  messages: WhatsappMessageRecord[];
  conversations: WhatsappConversationSummary[];
  unreadTotal: number;
  escalatedTotal: number;
  health: WhatsappHealthTelemetry;
  automations: WhatsappAutomationTriggerConfig[];
  deadLetters: WhatsappDeadLetterItem[];
} {
  const store = getRestaurantStore(params.restaurantId);
  const messages = mergeMessagesWithStore(params.restaurantId, params.firestoreMessages || []);

  const grouped = new Map<string, WhatsappMessageRecord[]>();
  for (const msg of messages) {
    const phone = normalizePhoneDigits(msg.customerPhone) || 'unknown';
    const arr = grouped.get(phone) || [];
    arr.push(msg);
    grouped.set(phone, arr);
  }

  const conversations: WhatsappConversationSummary[] = [];
  let unreadTotal = 0;
  let escalatedTotal = 0;

  for (const [phone, list] of grouped.entries()) {
    list.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    const last = list[list.length - 1];
    const inbounds = list.filter((m) => m.direction === 'inbound');
    const lastInbound = inbounds[inbounds.length - 1] || null;
    const unreadCount = inbounds.filter((m) => m.readByOperator !== true).length;
    unreadTotal += unreadCount;

    const latestWithSuggestion = [...inbounds]
      .reverse()
      .find((m) => m.aiSuggestion != null);
    const latestAiSuggestion = latestWithSuggestion?.aiSuggestion || null;
    const escalated = Boolean(
      inbounds.some((m) => m.escalated && m.readByOperator !== true) ||
        latestAiSuggestion?.escalateToHuman
    );
    if (escalated) escalatedTotal += 1;

    const crm = store.crmContacts[phone] || null;
    const bestName =
      crm?.customerName ||
      [...list].reverse().find((m) => m.customerName && !m.customerName.startsWith('Customer '))?.customerName ||
      last.customerName ||
      `Customer ${phone.slice(-4)}`;

    const rawLatestIntent: WhatsappIntentType =
      latestAiSuggestion?.intent || lastInbound?.intent || 'general';
    const tagOverride = store.conversationTags?.[phone] || null;
    const derivedTags = deriveConversationMetadataTags({
      messages: list,
      latestIntent: rawLatestIntent,
      latestAiSuggestion,
      escalated,
      override: tagOverride,
    });
    const resolvedLatestIntent: WhatsappIntentType =
      rawLatestIntent !== 'general'
        ? rawLatestIntent
        : ((derivedTags.primaryTag.intent as WhatsappIntentType) || 'general');
    const hasManualTagOverride = Boolean(
      tagOverride && (tagOverride.added.length > 0 || tagOverride.removed.length > 0)
    );

    conversations.push({
      customerPhone: phone,
      customerName: bestName,
      waId: last.waId || phone,
      lastMessageAt: last.createdAt,
      lastMessagePreview: last.body || `[${last.messageType}]`,
      lastMessageDirection: last.direction,
      lastMessageStatus: last.status,
      unreadCount,
      messageCount: list.length,
      latestIntent: resolvedLatestIntent,
      primaryTag: derivedTags.primaryTag,
      metadataTags: derivedTags.tags,
      intentPriority: derivedTags.intentPriority,
      hasManualTagOverride,
      escalated,
      hasPendingAiSuggestion: latestAiSuggestion?.approvalStatus === 'pending_approval',
      latestAiSuggestion,
      serviceWindow: evaluate24HourServiceWindow(lastInbound?.createdAt || crm?.lastInboundAt || null),
      crm,
    });
  }

  conversations.sort((a, b) => Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt));

  // Sync health delivery stats accurately across merged messages
  const mergedStats = {
    received: 0,
    sent: 0,
    delivered: 0,
    read: 0,
    failed: 0,
    sandboxQueued: 0,
  };
  for (const m of messages) {
    if (m.direction === 'inbound') mergedStats.received += 1;
    else if (m.status === 'sent') mergedStats.sent += 1;
    else if (m.status === 'delivered') mergedStats.delivered += 1;
    else if (m.status === 'read') mergedStats.read += 1;
    else if (m.status === 'failed') mergedStats.failed += 1;
    else if (m.status === 'sandbox_queued') mergedStats.sandboxQueued += 1;
  }

  const lastIn = [...messages].reverse().find((m) => m.direction === 'inbound');
  const lastOut = [...messages]
    .reverse()
    .find((m) => m.direction === 'outbound' && m.status !== 'failed');

  const health: WhatsappHealthTelemetry = {
    ...store.health,
    lastIncomingMessageAt: store.health.lastIncomingMessageAt || lastIn?.createdAt || null,
    lastOutgoingMessageAt: store.health.lastOutgoingMessageAt || lastOut?.createdAt || null,
    deliveryStats: mergedStats,
  };

  return {
    messages,
    conversations,
    unreadTotal,
    escalatedTotal,
    health: redactWhatsappSecrets(health),
    automations: store.automations,
    deadLetters: store.deadLetters.slice(0, 20),
  };
}

export async function markConversationReadByOperator(params: {
  restaurantId: number;
  customerPhone: string;
  ownerUid?: string;
  idToken?: string;
}): Promise<number> {
  const store = getRestaurantStore(params.restaurantId);
  const normPhone = normalizePhoneDigits(params.customerPhone);
  let updated = 0;

  for (const msg of store.messages) {
    if (msg.customerPhone === normPhone && msg.direction === 'inbound' && msg.readByOperator !== true) {
      msg.readByOperator = true;
      updated += 1;
      if (params.ownerUid && params.idToken) {
        await patchDoc(
          `restaurants/${params.restaurantId}/whatsappMessages/${msg.id}`,
          { readByOperator: true },
          params.idToken
        ).catch(() => {});
      }
    }
  }

  if (updated > 0) {
    schedulePersist();
  }
  return updated;
}

export function dismissAiSuggestion(restaurantId: number, messageId: number): boolean {
  const store = getRestaurantStore(restaurantId);
  const target = store.messages.find((m) => m.id === messageId);
  if (!target || !target.aiSuggestion) return false;
  target.aiSuggestion = {
    ...target.aiSuggestion,
    approvalStatus: 'dismissed',
  };
  schedulePersist();
  return true;
}

export function attachAiSuggestionToMessage(
  restaurantId: number,
  messageId: number,
  suggestion: WhatsappAiSuggestion
): boolean {
  const store = getRestaurantStore(restaurantId);
  const target = store.messages.find((m) => m.id === messageId);
  if (!target) return false;
  target.aiSuggestion = suggestion;
  target.intent = suggestion.intent;
  target.escalated = suggestion.escalateToHuman;
  schedulePersist();
  emitRealtime({
    restaurantId,
    type: 'whatsapp:suggestion',
    payload: {
      messageId: target.id,
      customerPhone: target.customerPhone,
      suggestion,
    },
  });
  return true;
}

export function getWhatsappHealthTelemetry(restaurantId: number): WhatsappHealthTelemetry {
  const store = getRestaurantStore(restaurantId);
  recomputeDeliveryStats(store);
  return redactWhatsappSecrets({ ...store.health });
}

export function getWhatsappAutomations(restaurantId: number): WhatsappAutomationTriggerConfig[] {
  return getRestaurantStore(restaurantId).automations;
}

export function updateWhatsappAutomations(
  restaurantId: number,
  updates: Array<{
    trigger: WhatsappAutomationTriggerKey;
    enabled?: boolean;
    actions?: Partial<WhatsappAutomationTriggerConfig['actions']>;
    unansweredThresholdMinutes?: number;
  }>
): WhatsappAutomationTriggerConfig[] {
  const store = getRestaurantStore(restaurantId);
  for (const u of updates) {
    const target = store.automations.find((a) => a.trigger === u.trigger);
    if (!target) continue;
    if (typeof u.enabled === 'boolean') target.enabled = u.enabled;
    if (u.actions) {
      if (typeof u.actions.generateAiSuggestedReply === 'boolean') {
        target.actions.generateAiSuggestedReply = u.actions.generateAiSuggestedReply;
      }
      if (typeof u.actions.createCrmActivity === 'boolean') {
        target.actions.createCrmActivity = u.actions.createCrmActivity;
      }
      if (typeof u.actions.notifyOperator === 'boolean') {
        target.actions.notifyOperator = u.actions.notifyOperator;
      }
      // Promotional outbound is always strictly gated by opt-in consent
      if (typeof u.actions.allowPromotionalOutbound === 'boolean') {
        target.actions.allowPromotionalOutbound = u.actions.allowPromotionalOutbound;
      }
    }
    if (
      typeof u.unansweredThresholdMinutes === 'number' &&
      Number.isFinite(u.unansweredThresholdMinutes)
    ) {
      target.unansweredThresholdMinutes = Math.max(1, Math.min(1440, Math.round(u.unansweredThresholdMinutes)));
    }
  }
  schedulePersist();
  return store.automations;
}

export function getWhatsappDeadLetters(restaurantId: number): WhatsappDeadLetterItem[] {
  return getRestaurantStore(restaurantId).deadLetters;
}

export function getWhatsappCrmContact(
  restaurantId: number,
  customerPhone: string
): WhatsappCrmContactMirror | null {
  const store = getRestaurantStore(restaurantId);
  const norm = normalizePhoneDigits(customerPhone);
  return store.crmContacts[norm] || null;
}

export function setWhatsappCrmConsentForTest(
  restaurantId: number,
  customerPhone: string,
  consent: { whatsappOptIn: boolean; doNotContact?: boolean }
) {
  const store = getRestaurantStore(restaurantId);
  const norm = normalizePhoneDigits(customerPhone);
  const existing = store.crmContacts[norm];
  if (existing) {
    existing.whatsappOptIn = consent.whatsappOptIn;
    if (typeof consent.doNotContact === 'boolean') existing.doNotContact = consent.doNotContact;
    schedulePersist();
  }
}

export function updateWhatsappConversationTags(params: {
  restaurantId: number;
  customerPhone: string;
  addTag?: WhatsappTagKey;
  removeTag?: WhatsappTagKey;
  resetAuto?: boolean;
}): {
  customerPhone: string;
  primaryTag: WhatsappMetadataTag;
  metadataTags: WhatsappMetadataTag[];
  intentPriority: number;
  hasManualTagOverride: boolean;
} {
  const store = getRestaurantStore(params.restaurantId);
  const normPhone = normalizePhoneDigits(params.customerPhone);
  if (!store.conversationTags) {
    store.conversationTags = {};
  }

  if (params.resetAuto) {
    delete store.conversationTags[normPhone];
  } else {
    const existing = store.conversationTags[normPhone] || {
      added: [],
      removed: [],
      updatedAt: new Date().toISOString(),
    };
    const addedSet = new Set<WhatsappTagKey>(existing.added.filter(isValidWhatsappTagKey));
    const removedSet = new Set<WhatsappTagKey>(existing.removed.filter(isValidWhatsappTagKey));

    if (params.addTag && isValidWhatsappTagKey(params.addTag)) {
      removedSet.delete(params.addTag);
      addedSet.add(params.addTag);
    }
    if (params.removeTag && isValidWhatsappTagKey(params.removeTag)) {
      addedSet.delete(params.removeTag);
      removedSet.add(params.removeTag);
    }

    if (addedSet.size === 0 && removedSet.size === 0) {
      delete store.conversationTags[normPhone];
    } else {
      store.conversationTags[normPhone] = {
        added: Array.from(addedSet),
        removed: Array.from(removedSet),
        updatedAt: new Date().toISOString(),
      };
    }
  }

  schedulePersist();

  const threadMessages = store.messages
    .filter((m) => normalizePhoneDigits(m.customerPhone) === normPhone)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const inbounds = threadMessages.filter((m) => m.direction === 'inbound');
  const lastInbound = inbounds[inbounds.length - 1] || null;
  const latestAiSuggestion =
    [...inbounds].reverse().find((m) => m.aiSuggestion != null)?.aiSuggestion || null;
  const escalated = Boolean(
    inbounds.some((m) => m.escalated && m.readByOperator !== true) ||
      latestAiSuggestion?.escalateToHuman
  );

  const override = store.conversationTags[normPhone] || null;
  const derived = deriveConversationMetadataTags({
    messages: threadMessages,
    latestIntent: latestAiSuggestion?.intent || lastInbound?.intent || 'general',
    latestAiSuggestion,
    escalated,
    override,
  });

  emitRealtime({
    restaurantId: params.restaurantId,
    type: 'whatsapp:crm',
    payload: {
      customerPhone: normPhone,
      primaryTag: derived.primaryTag,
      metadataTags: derived.tags,
    },
  });

  return {
    customerPhone: normPhone,
    primaryTag: derived.primaryTag,
    metadataTags: derived.tags,
    intentPriority: derived.intentPriority,
    hasManualTagOverride: Boolean(
      override && (override.added.length > 0 || override.removed.length > 0)
    ),
  };
}

export function getStoredWhatsappMessages(restaurantId: number): WhatsappMessageRecord[] {
  return [...getRestaurantStore(restaurantId).messages];
}
