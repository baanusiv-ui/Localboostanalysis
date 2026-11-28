import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  Bot,
  Check,
  CheckCheck,
  Clock,
  Download,
  FileText,
  Image as ImageIcon,
  Layers,
  MapPin,
  MessageSquare,
  Mic,
  Paperclip,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Tag,
  TrendingUp,
  User,
  Users,
  Video,
  X,
  Zap,
} from 'lucide-react';
import { apiRequest, getFreshAuthToken, type WorkspaceData } from '../../lib/api';
import { resolveRestaurantWhatsAppNumber } from '../../lib/whatsapp-qr';
import {
  deriveConversationMetadataTags,
  getWhatsappTagStyles,
  sortWhatsappConversations,
  WHATSAPP_TAG_CATALOG,
  type WhatsappConversationSortKey,
  type WhatsappMetadataTag,
  type WhatsappTagKey,
} from '../../lib/whatsapp-tags';
import { WhatsAppAnalyticsView } from '../WhatsAppAnalyticsView';
import { WhatsAppQrGenerator } from '../WhatsAppQrGenerator';
import { WhatsAppVisualInsightsTab } from '../WhatsAppVisualInsightsTab';

interface MediaMetadata {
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

interface AiSuggestion {
  intent: string;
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

interface InboxMessage {
  id: number;
  restaurantId: number;
  customerPhone: string;
  customerName: string;
  waId?: string | null;
  direction: 'inbound' | 'outbound';
  messageType: 'text' | 'image' | 'video' | 'audio' | 'document' | 'location' | 'interactive' | 'template';
  body: string;
  wamid: string | null;
  deliveryMode: string;
  status: 'received' | 'sent' | 'sandbox_queued' | 'delivered' | 'read' | 'failed';
  statusError?: string | null;
  statusUpdatedAt?: string | null;
  mediaMetadata?: MediaMetadata | null;
  readByOperator?: boolean;
  customerId?: number | null;
  aiSuggestion?: AiSuggestion | null;
  intent?: string | null;
  escalated?: boolean;
  createdAt: string;
}

interface CrmContactMirror {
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
  leadStatus: string;
  followUpStatus: string;
  whatsappOptIn: boolean;
  doNotContact: boolean;
  messageCount: number;
  escalatedCount: number;
}

interface ConversationSummary {
  customerPhone: string;
  customerName: string;
  waId: string;
  lastMessageAt: string;
  lastMessagePreview: string;
  lastMessageDirection: 'inbound' | 'outbound';
  lastMessageStatus: string;
  unreadCount: number;
  messageCount: number;
  latestIntent: string;
  primaryTag?: WhatsappMetadataTag;
  metadataTags?: WhatsappMetadataTag[];
  intentPriority?: number;
  hasManualTagOverride?: boolean;
  escalated: boolean;
  hasPendingAiSuggestion: boolean;
  latestAiSuggestion: AiSuggestion | null;
  serviceWindow: {
    isOpen: boolean;
    lastInboundAt: string | null;
    expiresAt: string | null;
    remainingMinutes: number;
  };
  crm: CrmContactMirror | null;
}

interface EnrichedConversationSummary extends ConversationSummary {
  primaryTag: WhatsappMetadataTag;
  metadataTags: WhatsappMetadataTag[];
  intentPriority: number;
  hasManualTagOverride: boolean;
}

interface AutomationConfig {
  trigger: string;
  label: string;
  description: string;
  enabled: boolean;
  actions: {
    generateAiSuggestedReply: boolean;
    createCrmActivity: boolean;
    notifyOperator: boolean;
    allowPromotionalOutbound: boolean;
  };
  unansweredThresholdMinutes?: number;
  lastTriggeredAt: string | null;
  triggerCount: number;
}

interface InboxPayload {
  messages: InboxMessage[];
  conversations: ConversationSummary[];
  unreadTotal: number;
  escalatedTotal: number;
  automations: AutomationConfig[];
  deadLetters: Array<{
    id: string;
    kind: string;
    createdAt: string;
    lastError: string;
    status: string;
  }>;
}

interface ApprovedTemplateOption {
  name: string;
  label: string;
  language: string;
  status?: string;
  category?: string;
}

interface FetchChatsSyncSummary {
  syncedAt: string;
  firestoreMessagesCount: number;
  drainedQueuedCount: number;
  totalConversations: number;
  totalMessages: number;
  phoneNumberId: string;
  wabaId: string;
  apiVersion: string;
  cloudApiConnected: boolean;
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  qualityRating: string | null;
  accountStatus: string | null;
  templatesCount: number;
  approvedTemplates: ApprovedTemplateOption[];
  cloudError: string | null;
  note: string;
}

interface FetchChatsResponse extends InboxPayload {
  syncSummary: FetchChatsSyncSummary;
}

type FilterKey = 'all' | 'unread' | 'escalated' | 'enquiries' | 'outside_24h';
type ComposerMode = 'text' | 'template' | 'image' | 'document' | 'audio' | 'interactive_buttons';

const APPROVED_TEMPLATES: ApprovedTemplateOption[] = [
  { name: 'hello_world', label: 'Hello World (Default)', language: 'en_US' },
  { name: 'table_booking_confirmation', label: 'Table Booking Confirmation', language: 'en_US' },
  { name: 'takeaway_pickup_eta', label: 'Takeaway Pickup ETA', language: 'en_US' },
  { name: 'operating_hours_address', label: 'Operating Hours & Address', language: 'en_US' },
  { name: 'customer_feedback_support', label: 'Customer Feedback Support', language: 'en_US' },
];

function formatWindowRemaining(minutes: number): string {
  if (minutes <= 0) return 'Expired';
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return hrs > 0 ? `${hrs}h ${mins}m left` : `${mins}m left`;
}

function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function WhatsAppInboxView({
  workspace,
  userRole,
  onNavigate,
}: {
  workspace: WorkspaceData;
  userRole: 'owner' | 'manager' | 'operator';
  onNavigate: (moduleId: string) => void;
}) {
  const restaurantId = workspace.restaurant.id;
  const restaurantName = workspace.restaurant.name;
  const restaurantWhatsAppNumber = useMemo(
    () => resolveRestaurantWhatsAppNumber(workspace),
    [workspace]
  );
  const canManage = userRole === 'owner' || userRole === 'manager';

  const [activeTab, setActiveTab] = useState<'inbox' | 'insights' | 'analytics' | 'automations' | 'qr'>('inbox');
  const [messages, setMessages] = useState<InboxMessage[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [automations, setAutomations] = useState<AutomationConfig[]>([]);
  const [unreadTotal, setUnreadTotal] = useState(0);
  const [escalatedTotal, setEscalatedTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [sseStatus, setSseStatus] = useState<'connecting' | 'live' | 'reconnecting'>('connecting');

  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<FilterKey>('all');
  const [selectedTagFilter, setSelectedTagFilter] = useState<'all' | WhatsappTagKey>('all');
  const [sortBy, setSortBy] = useState<WhatsappConversationSortKey>('recent');
  const [updatingTags, setUpdatingTags] = useState(false);
  const [selectedPhone, setSelectedPhone] = useState<string>('');
  const [showCrmPane, setShowCrmPane] = useState(true);

  // AI Assistant state
  const [aiLangTab, setAiLangTab] = useState<'ta' | 'en'>('ta');
  const [editableAiReply, setEditableAiReply] = useState('');
  const [regeneratingAi, setRegeneratingAi] = useState(false);

  // Composer state
  const [composerMode, setComposerMode] = useState<ComposerMode>('text');
  const [messageText, setMessageText] = useState('');
  const [templateName, setTemplateName] = useState('hello_world');
  const [templateLang, setTemplateLang] = useState('en_US');
  const [mediaUrl, setMediaUrl] = useState('');
  const [filename, setFilename] = useState('');
  const [button1, setButton1] = useState('Confirm Booking');
  const [button2, setButton2] = useState('View Menu');
  const [isPromotional, setIsPromotional] = useState(false);
  const [sending, setSending] = useState(false);
  const [savingAutomations, setSavingAutomations] = useState(false);
  const [fetchingChats, setFetchingChats] = useState(false);
  const [liveTemplates, setLiveTemplates] = useState<ApprovedTemplateOption[]>([]);

  const [notice, setNotice] = useState<{
    type: 'ok' | 'err';
    text: string;
    canRetrySandbox?: boolean;
  } | null>(null);

  const availableTemplates = useMemo(() => {
    const merged = new Map<string, ApprovedTemplateOption>();
    for (const tpl of liveTemplates) {
      merged.set(tpl.name, tpl);
    }
    for (const tpl of APPROVED_TEMPLATES) {
      if (!merged.has(tpl.name)) {
        merged.set(tpl.name, tpl);
      }
    }
    return Array.from(merged.values());
  }, [liveTemplates]);

  const chatEndRef = useRef<HTMLDivElement>(null);

  const loadInbox = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const data = await apiRequest<InboxPayload>(
          `/api/v1/restaurants/${restaurantId}/whatsapp/inbox`
        );
        setMessages(data.messages || []);
        setConversations(data.conversations || []);
        setAutomations(data.automations || []);
        setUnreadTotal(data.unreadTotal || 0);
        setEscalatedTotal(data.escalatedTotal || 0);
        setSelectedPhone((prev) => {
          if (prev && (data.conversations || []).some((c) => c.customerPhone === prev)) {
            return prev;
          }
          return data.conversations?.[0]?.customerPhone || '';
        });
      } catch (err: any) {
        if (!silent) {
          setNotice({ type: 'err', text: err?.message || 'Failed to load WhatsApp Inbox.' });
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [restaurantId]
  );

  const handleFetchChats = useCallback(async () => {
    setFetchingChats(true);
    setNotice(null);
    try {
      const data = await apiRequest<FetchChatsResponse>(
        `/api/v1/restaurants/${restaurantId}/whatsapp/fetch-chats`,
        { method: 'POST' }
      );
      setMessages(data.messages || []);
      setConversations(data.conversations || []);
      setAutomations(data.automations || []);
      setUnreadTotal(data.unreadTotal || 0);
      setEscalatedTotal(data.escalatedTotal || 0);
      setSelectedPhone((prev) => {
        if (prev && (data.conversations || []).some((c) => c.customerPhone === prev)) {
          return prev;
        }
        return data.conversations?.[0]?.customerPhone || '';
      });
      if (data.syncSummary?.approvedTemplates?.length) {
        setLiveTemplates(data.syncSummary.approvedTemplates);
      }
      setNotice({
        type: data.syncSummary?.cloudApiConnected || (data.conversations?.length || 0) > 0 ? 'ok' : 'err',
        text: data.syncSummary?.note || 'WhatsApp chats synced.',
      });
    } catch (err: any) {
      setNotice({
        type: 'err',
        text: err?.message || 'Failed to fetch WhatsApp chats.',
      });
    } finally {
      setFetchingChats(false);
    }
  }, [restaurantId]);

  // Initial fetch + Real-Time Server-Sent Events (SSE) push channel
  useEffect(() => {
    void loadInbox(false);

    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const connectStream = async () => {
      if (cancelled) return;
      setSseStatus('connecting');
      const token = await getFreshAuthToken();
      if (!token || cancelled) return;

      es = new EventSource(
        `/api/v1/restaurants/${restaurantId}/whatsapp/stream?token=${encodeURIComponent(token)}`
      );

      es.addEventListener('whatsapp:connected', () => {
        if (!cancelled) setSseStatus('live');
      });

      const handleRefreshEvent = () => {
        if (!cancelled) {
          void loadInbox(true);
        }
      };

      es.addEventListener('whatsapp:message', handleRefreshEvent);
      es.addEventListener('whatsapp:status', handleRefreshEvent);
      es.addEventListener('whatsapp:suggestion', handleRefreshEvent);
      es.addEventListener('whatsapp:crm', handleRefreshEvent);
      es.addEventListener('whatsapp:automation', handleRefreshEvent);

      es.onerror = () => {
        if (cancelled) return;
        setSseStatus('reconnecting');
        es?.close();
        es = null;
        if (!reconnectTimer) {
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            void connectStream();
          }, 4000);
        }
      };
    };

    void connectStream();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      es?.close();
    };
  }, [restaurantId, loadInbox]);

  const enrichedConversations = useMemo<EnrichedConversationSummary[]>(() => {
    const messagesByPhone = new Map<string, InboxMessage[]>();
    for (const msg of messages) {
      const arr = messagesByPhone.get(msg.customerPhone) || [];
      arr.push(msg);
      messagesByPhone.set(msg.customerPhone, arr);
    }

    return conversations.map((c) => {
      if (c.primaryTag && Array.isArray(c.metadataTags) && c.metadataTags.length > 0) {
        return {
          ...c,
          primaryTag: c.primaryTag,
          metadataTags: c.metadataTags,
          intentPriority:
            typeof c.intentPriority === 'number' ? c.intentPriority : c.primaryTag.priority,
          hasManualTagOverride: Boolean(c.hasManualTagOverride),
        };
      }
      const derived = deriveConversationMetadataTags({
        messages: messagesByPhone.get(c.customerPhone) || [],
        latestIntent: c.latestIntent,
        latestAiSuggestion: c.latestAiSuggestion,
        escalated: c.escalated,
      });
      return {
        ...c,
        primaryTag: derived.primaryTag,
        metadataTags: derived.tags,
        intentPriority: derived.intentPriority,
        hasManualTagOverride: Boolean(c.hasManualTagOverride),
      };
    });
  }, [conversations, messages]);

  const tagCounts = useMemo(() => {
    const counts = new Map<WhatsappTagKey, number>();
    for (const def of WHATSAPP_TAG_CATALOG) {
      counts.set(def.key, 0);
    }
    for (const conv of enrichedConversations) {
      const seen = new Set<WhatsappTagKey>();
      for (const tag of conv.metadataTags) {
        if (!seen.has(tag.key)) {
          seen.add(tag.key);
          counts.set(tag.key, (counts.get(tag.key) || 0) + 1);
        }
      }
    }
    return counts;
  }, [enrichedConversations]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = enrichedConversations.filter((c) => {
      if (activeFilter === 'unread' && c.unreadCount === 0) return false;
      if (activeFilter === 'escalated' && !c.escalated) return false;
      if (
        activeFilter === 'enquiries' &&
        !c.metadataTags.some((t) =>
          ['enquiry', 'menu', 'reservation', 'order'].includes(t.key)
        )
      ) {
        return false;
      }
      if (activeFilter === 'outside_24h' && c.serviceWindow.isOpen) return false;
      if (selectedTagFilter !== 'all' && !c.metadataTags.some((t) => t.key === selectedTagFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        c.customerName.toLowerCase().includes(q) ||
        c.customerPhone.includes(q) ||
        c.lastMessagePreview.toLowerCase().includes(q) ||
        c.latestIntent.toLowerCase().includes(q) ||
        c.metadataTags.some(
          (t) => t.label.toLowerCase().includes(q) || t.key.toLowerCase().includes(q)
        )
      );
    });
    return sortWhatsappConversations(filtered, sortBy);
  }, [enrichedConversations, searchQuery, activeFilter, selectedTagFilter, sortBy]);

  const activeConversation = useMemo<EnrichedConversationSummary | null>(
    () =>
      enrichedConversations.find((c) => c.customerPhone === selectedPhone) ||
      filteredConversations[0] ||
      null,
    [enrichedConversations, filteredConversations, selectedPhone]
  );

  const activeMessages = useMemo(() => {
    if (!activeConversation) return [];
    return messages
      .filter((m) => m.customerPhone === activeConversation.customerPhone)
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  }, [messages, activeConversation]);

  const latestInboundWithSuggestion = useMemo(() => {
    return (
      [...activeMessages]
        .reverse()
        .find((m) => m.direction === 'inbound' && m.aiSuggestion && m.aiSuggestion.approvalStatus === 'pending_approval') ||
      [...activeMessages].reverse().find((m) => m.direction === 'inbound') ||
      null
    );
  }, [activeMessages]);

  // Sync editable AI reply when conversation or language tab changes
  useEffect(() => {
    const sug = latestInboundWithSuggestion?.aiSuggestion;
    if (!sug) {
      setEditableAiReply('');
      return;
    }
    setEditableAiReply(aiLangTab === 'ta' ? sug.replyTamil : sug.replyEnglish);
  }, [latestInboundWithSuggestion?.id, aiLangTab, latestInboundWithSuggestion?.aiSuggestion?.generatedAt]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeMessages.length, activeConversation?.customerPhone]);

  const handleSelectConversation = async (phone: string) => {
    setSelectedPhone(phone);
    setNotice(null);
    const conv = conversations.find((c) => c.customerPhone === phone);
    if (conv && conv.unreadCount > 0) {
      try {
        await apiRequest(`/api/v1/restaurants/${restaurantId}/whatsapp/conversations/${phone}/read`, {
          method: 'POST',
        });
        void loadInbox(true);
      } catch {
        // non-blocking
      }
    }
  };

  const handleUpdateConversationTag = async (
    phone: string,
    payload: { addTag?: WhatsappTagKey; removeTag?: WhatsappTagKey; resetAuto?: boolean }
  ) => {
    if (!canManage) return;
    setUpdatingTags(true);
    setNotice(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        customerPhone: string;
        primaryTag: WhatsappMetadataTag;
        metadataTags: WhatsappMetadataTag[];
        intentPriority: number;
        hasManualTagOverride: boolean;
      }>(`/api/v1/restaurants/${restaurantId}/whatsapp/conversations/${encodeURIComponent(phone)}/tags`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setConversations((prev) =>
        prev.map((c) =>
          c.customerPhone === phone
            ? {
                ...c,
                primaryTag: res.primaryTag,
                metadataTags: res.metadataTags,
                intentPriority: res.intentPriority,
                hasManualTagOverride: res.hasManualTagOverride,
              }
            : c
        )
      );
    } catch (err: any) {
      setNotice({
        type: 'err',
        text: err?.message || 'Failed to update conversation metadata tags.',
      });
    } finally {
      setUpdatingTags(false);
    }
  };

  const handleDispatchMessage = async (opts: {
    mode: ComposerMode;
    text?: string;
    forceSandbox?: boolean;
    approvedSuggestionMessageId?: number;
  }) => {
    if (!activeConversation || !canManage) return;
    setSending(true);
    setNotice(null);
    try {
      const payload: Record<string, any> = {
        recipientPhone: activeConversation.customerPhone,
        customerName: activeConversation.customerName,
        mode: opts.mode,
        confirmOwnerSend: true,
        isPromotional,
        forceSandbox: opts.forceSandbox === true,
        idempotencyKey: `inbox_${restaurantId}_${activeConversation.customerPhone}_${Date.now()}`,
        ...(opts.approvedSuggestionMessageId
          ? { approvedSuggestionMessageId: opts.approvedSuggestionMessageId }
          : {}),
      };

      if (opts.mode === 'text') {
        payload.messageText = (opts.text ?? messageText).trim();
      } else if (opts.mode === 'template') {
        payload.templateName = templateName;
        payload.languageCode = templateLang;
      } else if (opts.mode === 'image' || opts.mode === 'document' || opts.mode === 'audio') {
        payload.mediaUrl = mediaUrl.trim();
        payload.caption = (opts.text ?? messageText).trim();
        if (opts.mode === 'document' && filename.trim()) {
          payload.filename = filename.trim();
        }
      } else if (opts.mode === 'interactive_buttons') {
        payload.messageText = (opts.text ?? messageText).trim() || 'How would you like to proceed?';
        payload.buttons = [
          { id: 'btn_1', title: button1.trim() || 'Confirm' },
          { id: 'btn_2', title: button2.trim() || 'View Menu' },
        ];
      }

      const res = await apiRequest<{
        sent: boolean;
        deliveryMode: string;
        warning?: string;
        message?: InboxMessage;
      }>(`/api/v1/restaurants/${restaurantId}/whatsapp/send`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (!opts.approvedSuggestionMessageId) {
        setMessageText('');
        setMediaUrl('');
        setFilename('');
      }
      await loadInbox(true);
      setNotice({
        type: 'ok',
        text:
          res.warning ||
          `Sent via Meta Cloud API to +${activeConversation.customerPhone}${res.message?.wamid ? ` (${res.message.wamid})` : ''}.`,
      });
    } catch (err: any) {
      const isAuthOrWindow =
        err?.code === 'META_CLOUD_API_AUTH_ERROR' ||
        err?.code === 'WINDOW_EXPIRED_TEMPLATE_REQUIRED';
      setNotice({
        type: 'err',
        text: err?.message || 'Failed to send WhatsApp message.',
        canRetrySandbox: err?.code === 'META_CLOUD_API_AUTH_ERROR',
      });
      if (err?.code === 'WINDOW_EXPIRED_TEMPLATE_REQUIRED') {
        setComposerMode('template');
      }
      void isAuthOrWindow;
    } finally {
      setSending(false);
    }
  };

  const handleRegenerateAi = async () => {
    if (!activeConversation || !latestInboundWithSuggestion) return;
    setRegeneratingAi(true);
    setNotice(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/whatsapp/ai-suggest`, {
        method: 'POST',
        body: JSON.stringify({
          messageId: latestInboundWithSuggestion.id,
          customerName: activeConversation.customerName,
          inboundBody: latestInboundWithSuggestion.body,
        }),
      });
      await loadInbox(true);
      setNotice({ type: 'ok', text: 'Refreshed bilingual Tamil & English AI suggestion.' });
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Failed to regenerate AI suggestion.' });
    } finally {
      setRegeneratingAi(false);
    }
  };

  const handleDismissAi = async () => {
    if (!latestInboundWithSuggestion) return;
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/whatsapp/ai-suggest/${latestInboundWithSuggestion.id}/dismiss`,
        { method: 'POST' }
      );
      await loadInbox(true);
    } catch {
      // non-blocking
    }
  };

  const handleDownloadMedia = async (mediaId: string, fallbackName: string) => {
    try {
      const token = await getFreshAuthToken();
      if (!token) throw new Error('Sign-in token required.');
      const res = await fetch(`/api/v1/restaurants/${restaurantId}/whatsapp/media/${encodeURIComponent(mediaId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j?.error || `Media download failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fallbackName || `whatsapp_${mediaId}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Unable to download media attachment.' });
    }
  };

  const handleToggleAutomation = (trigger: string, field: 'enabled' | keyof AutomationConfig['actions']) => {
    setAutomations((prev) =>
      prev.map((a) => {
        if (a.trigger !== trigger) return a;
        if (field === 'enabled') return { ...a, enabled: !a.enabled };
        return {
          ...a,
          actions: {
            ...a.actions,
            [field]: !a.actions[field],
          },
        };
      })
    );
  };

  const handleSaveAutomations = async () => {
    setSavingAutomations(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ automations: AutomationConfig[] }>(
        `/api/v1/restaurants/${restaurantId}/whatsapp/automations`,
        {
          method: 'PUT',
          body: JSON.stringify({ automations }),
        }
      );
      setAutomations(res.automations || automations);
      setNotice({ type: 'ok', text: 'WhatsApp automation triggers saved.' });
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Failed to save automation triggers.' });
    } finally {
      setSavingAutomations(false);
    }
  };

  const renderDeliveryIcon = (msg: InboxMessage) => {
    if (msg.direction !== 'outbound') return null;
    if (msg.status === 'failed') {
      return (
        <span
          className="inline-flex items-center gap-0.5 text-red-200 font-medium"
          title={msg.statusError || 'Delivery failed'}
        >
          <AlertTriangle className="w-3 h-3" />
          <span>Failed</span>
        </span>
      );
    }
    if (msg.status === 'read') {
      return (
        <span className="inline-flex items-center gap-0.5 text-[10px] text-sky-200" title="Read by recipient">
          <CheckCheck className="w-3.5 h-3.5" aria-label="Read" />
          <span>Read</span>
        </span>
      );
    }
    if (msg.status === 'delivered') {
      return (
        <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-100" title="Delivered to recipient device">
          <CheckCheck className="w-3.5 h-3.5" aria-label="Delivered" />
          <span>Delivered</span>
        </span>
      );
    }
    if (msg.status === 'sent') {
      return (
        <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-100/90" title="Accepted by Meta Cloud API (awaiting delivery webhook)">
          <Check className="w-3.5 h-3.5" aria-label="Provider accepted" />
          <span>Accepted</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-0.5 text-[10px] opacity-85" title="Queued locally in sandbox mode">
        <Clock className="w-3 h-3" />
        <span>Queued</span>
      </span>
    );
  };

  const renderMessageTypeBadge = (msg: InboxMessage) => {
    if (msg.messageType === 'text') return null;
    const iconMap = {
      image: ImageIcon,
      video: Video,
      audio: Mic,
      document: FileText,
      location: MapPin,
      interactive: Layers,
      template: Zap,
    };
    const Icon = iconMap[msg.messageType] || Paperclip;
    return (
      <div className="flex items-center justify-between gap-2 pb-1 mb-1 border-b border-current/15 text-[11px]">
        <span className="inline-flex items-center gap-1 font-medium capitalize">
          <Icon className="w-3 h-3" />
          <span>{msg.mediaMetadata?.filename || msg.messageType}</span>
          {msg.mediaMetadata?.mimeType && (
            <span className="opacity-70 font-mono text-[10px]">({msg.mediaMetadata.mimeType})</span>
          )}
        </span>
        {msg.mediaMetadata?.mediaId && (
          <button
            type="button"
            onClick={() =>
              void handleDownloadMedia(
                msg.mediaMetadata!.mediaId!,
                msg.mediaMetadata?.filename || `${msg.messageType}_${msg.mediaMetadata!.mediaId}`
              )
            }
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/10 hover:bg-black/20 text-[10px] cursor-pointer"
          >
            <Download className="w-2.5 h-2.5" />
            <span>Download</span>
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Top Workspace Header */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <MessageSquare className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-semibold text-slate-950">WhatsApp Inbox</h1>
              <span className="text-xs font-mono text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
                {restaurantWhatsAppNumber || 'Number not configured'}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-medium px-2 py-0.5 rounded ${
                  sseStatus === 'live'
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-amber-50 text-amber-700'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    sseStatus === 'live' ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse'
                  }`}
                />
                {sseStatus === 'live' ? 'Real-Time Stream Active' : 'Connecting Stream...'}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Two-way Meta Cloud API v21.0 messaging · Tamil &amp; English AI replies with human approval · CRM synced
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex bg-slate-100 p-1 rounded-md text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('inbox')}
              className={`px-3 py-1 rounded font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'inbox' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Conversations ({conversations.length})
              {unreadTotal > 0 && (
                <span className="ml-1.5 px-1.5 py-0.2 bg-emerald-600 text-white rounded text-[10px]">
                  {unreadTotal}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('insights')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'insights'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" />
              <span>Visual Insights</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('analytics')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'analytics'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>WhatsApp Analytics</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('automations')}
              className={`px-3 py-1 rounded font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'automations'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Automation Triggers ({automations.filter((a) => a.enabled).length}/7)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('qr')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'qr'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Chat QR Code</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('connectivity:whatsapp_services')}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            WhatsApp Connectivity
          </button>
          <button
            type="button"
            onClick={() => void handleFetchChats()}
            disabled={loading || fetchingChats}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-md cursor-pointer disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || fetchingChats ? 'animate-spin' : ''}`} />
            <span>{fetchingChats ? 'Fetching Chats...' : 'Fetch Chats'}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`px-4 py-2.5 rounded-md border text-xs flex flex-wrap items-center justify-between gap-2 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <span>{notice.text}</span>
          <div className="flex items-center gap-2">
            {notice.canRetrySandbox && (
              <button
                type="button"
                onClick={() => void handleDispatchMessage({ mode: composerMode, forceSandbox: true })}
                className="px-2.5 py-1 bg-white border border-red-300 rounded text-[11px] font-medium hover:bg-red-100 cursor-pointer"
              >
                Save to Sandbox
              </button>
            )}
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {activeTab === 'qr' ? (
        <WhatsAppQrGenerator
          restaurantName={restaurantName}
          initialPhone={restaurantWhatsAppNumber}
        />
      ) : activeTab === 'insights' ? (
        <WhatsAppVisualInsightsTab
          restaurantId={restaurantId}
          restaurantName={restaurantName}
          inboxMessages={messages}
          loadingInbox={loading || fetchingChats}
          onFetchChats={handleFetchChats}
          onOpenInbox={() => setActiveTab('inbox')}
        />
      ) : activeTab === 'analytics' ? (
        <WhatsAppAnalyticsView
          restaurantId={restaurantId}
          restaurantName={restaurantName}
          inboxMessages={messages}
          canManage={canManage}
          onOpenAutomations={() => setActiveTab('automations')}
          onOpenCrmSettings={() => onNavigate('crm')}
        />
      ) : activeTab === 'automations' ? (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-200">
            <div>
              <h2 className="text-sm font-semibold text-slate-950">
                WhatsApp Automation Triggers &amp; Guardrails
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Configure real-time actions when customer messages arrive. Promotional outbound messages are strictly blocked without verified CRM WhatsApp opt-in consent.
              </p>
            </div>
            {canManage && (
              <button
                type="button"
                onClick={handleSaveAutomations}
                disabled={savingAutomations}
                className="px-4 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-md cursor-pointer disabled:opacity-50"
              >
                {savingAutomations ? 'Saving...' : 'Save Automation Rules'}
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-200">
            {automations.map((rule) => (
              <div key={rule.trigger} className="py-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div className="space-y-1 max-w-xl">
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        disabled={!canManage}
                        onChange={() => handleToggleAutomation(rule.trigger, 'enabled')}
                        className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <span className="text-xs font-semibold text-slate-900">{rule.label}</span>
                    </label>
                    <span className="font-mono text-[10px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                      {rule.trigger}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      Fired {rule.triggerCount}×
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 pl-6">{rule.description}</p>
                </div>

                <div className="flex flex-wrap items-center gap-3 pl-6 lg:pl-0 text-xs">
                  <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rule.actions.generateAiSuggestedReply}
                      disabled={!canManage || !rule.enabled}
                      onChange={() => handleToggleAutomation(rule.trigger, 'generateAiSuggestedReply')}
                    />
                    <span>AI Tamil/EN Reply</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rule.actions.createCrmActivity}
                      disabled={!canManage || !rule.enabled}
                      onChange={() => handleToggleAutomation(rule.trigger, 'createCrmActivity')}
                    />
                    <span>CRM Activity</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rule.actions.notifyOperator}
                      disabled={!canManage || !rule.enabled}
                      onChange={() => handleToggleAutomation(rule.trigger, 'notifyOperator')}
                    />
                    <span>Notify Operator</span>
                  </label>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* Main Split-Pane WhatsApp Inbox */
        <div className="grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-lg overflow-hidden min-h-[680px]">
          {/* Left Pane: Conversation List */}
          <div className="lg:col-span-3 border-r border-slate-200 flex flex-col bg-slate-50/70">
            <div className="p-3 border-b border-slate-200 bg-white space-y-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search customer, phone, tag, text..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <label htmlFor="wa-inbox-sort" className="text-[11px] font-medium text-slate-500 whitespace-nowrap shrink-0">
                  Sort:
                </label>
                <select
                  id="wa-inbox-sort"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as WhatsappConversationSortKey)}
                  className="flex-1 min-w-0 px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded focus:outline-hidden focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                >
                  <option value="recent">Most Recent</option>
                  <option value="intent_priority">Intent Priority (Support &amp; Reservation)</option>
                  <option value="tag_alpha">Metadata Tag (A–Z)</option>
                  <option value="unread_first">Unread First</option>
                </select>
              </div>
              <div className="flex flex-wrap gap-1 text-[11px]">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'unread', label: `Unread (${unreadTotal})` },
                    { id: 'escalated', label: `Escalated (${escalatedTotal})` },
                    { id: 'enquiries', label: 'Enquiries' },
                    { id: 'outside_24h', label: 'Outside 24h' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setActiveFilter(f.id)}
                    className={`px-2 py-1 rounded font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                      activeFilter === f.id
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              {/* Auto-Applied Intent Metadata Tag Filter Bar */}
              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <Tag className="w-3 h-3 text-slate-400" />
                    <span>Intent Tags</span>
                  </span>
                  {selectedTagFilter !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setSelectedTagFilter('all')}
                      className="text-[10px] font-medium text-emerald-700 hover:underline cursor-pointer"
                    >
                      Clear tag
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setSelectedTagFilter('all')}
                    className={`px-2 py-0.5 rounded border text-[10px] font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                      selectedTagFilter === 'all'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    All <span className="font-mono tabular-nums opacity-80">({enrichedConversations.length})</span>
                  </button>
                  {WHATSAPP_TAG_CATALOG.filter(
                    (def) =>
                      def.key === 'support' ||
                      def.key === 'reservation' ||
                      def.key === 'order' ||
                      (tagCounts.get(def.key) || 0) > 0
                  ).map((def) => {
                    const count = tagCounts.get(def.key) || 0;
                    const styles = getWhatsappTagStyles(def.key);
                    const isSelected = selectedTagFilter === def.key;
                    return (
                      <button
                        key={def.key}
                        type="button"
                        onClick={() =>
                          setSelectedTagFilter((prev) => (prev === def.key ? 'all' : def.key))
                        }
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                          isSelected ? styles.activeFilter : styles.badge
                        }`}
                        title={def.description}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-white' : styles.dot}`}
                        />
                        <span>{def.label}</span>
                        <span className="font-mono tabular-nums opacity-80">{count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-200/70 max-h-[560px]">
              {filteredConversations.length === 0 ? (
                <div className="p-6 text-center space-y-3">
                  <MessageSquare className="w-8 h-8 text-slate-300 mx-auto" />
                  <p className="text-xs text-slate-600 font-medium">
                    {conversations.length === 0
                      ? 'No WhatsApp chats fetched yet'
                      : 'No conversations match this filter'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Incoming WhatsApp webhook messages from customers appear here in real time. Click Fetch Chats to drain queued webhooks, sync Firestore chats, and verify Meta Cloud API v21.0.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleFetchChats()}
                      disabled={fetchingChats}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-md cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${fetchingChats ? 'animate-spin' : ''}`} />
                      <span>{fetchingChats ? 'Fetching...' : 'Fetch Chats'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('connections')}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
                    >
                      Health &amp; Setup
                    </button>
                  </div>
                </div>
              ) : (
                filteredConversations.map((conv) => {
                  const isActive = conv.customerPhone === activeConversation?.customerPhone;
                  return (
                    <button
                      key={conv.customerPhone}
                      type="button"
                      onClick={() => void handleSelectConversation(conv.customerPhone)}
                      className={`w-full text-left p-3 transition-colors cursor-pointer flex items-start gap-2.5 ${
                        isActive
                          ? 'bg-white border-l-4 border-emerald-600'
                          : 'hover:bg-white/80'
                      }`}
                    >
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center font-semibold text-xs shrink-0 ${
                          conv.escalated
                            ? 'bg-red-100 text-red-700'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {conv.customerName.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold text-slate-900 truncate">
                            {conv.customerName}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400 shrink-0">
                            {formatShortTime(conv.lastMessageAt)}
                          </span>
                        </div>
                        <p className="text-[10px] font-mono text-slate-500">+{conv.customerPhone}</p>
                        <p className="text-[11px] text-slate-600 truncate">
                          {conv.lastMessageDirection === 'outbound' ? 'You: ' : ''}
                          {conv.lastMessagePreview}
                        </p>
                        <div className="flex items-center justify-between gap-1 pt-0.5">
                          <div className="flex items-center gap-1 flex-wrap">
                            {conv.metadataTags.slice(0, 2).map((tag) => {
                              const styles = getWhatsappTagStyles(tag.key);
                              return (
                                <span
                                  key={tag.key}
                                  title={
                                    tag.source === 'manual'
                                      ? `${tag.label} (Manual tag)`
                                      : `${tag.label} — ${tag.reason || 'Auto-tagged from detected intent'}`
                                  }
                                  className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.2 border rounded font-medium ${styles.badge}`}
                                >
                                  <span className={`w-1.5 h-1.5 rounded-full ${styles.dot}`} />
                                  <span>{tag.label}</span>
                                </span>
                              );
                            })}
                            {conv.metadataTags.length > 2 && (
                              <span className="text-[10px] px-1 py-0.2 bg-slate-100 text-slate-600 border border-slate-200 rounded font-mono tabular-nums">
                                +{conv.metadataTags.length - 2}
                              </span>
                            )}
                            {conv.escalated && (
                              <span className="text-[10px] px-1.5 py-0.2 bg-red-100 text-red-700 font-semibold rounded">
                                Escalated
                              </span>
                            )}
                            {!conv.serviceWindow.isOpen && (
                              <span className="text-[10px] px-1.5 py-0.2 bg-amber-100 text-amber-800 rounded">
                                24h Closed
                              </span>
                            )}
                          </div>
                          {conv.unreadCount > 0 && (
                            <span className="px-1.5 py-0.2 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                              {conv.unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Center Pane: Thread + AI Assistant + Composer */}
          <div
            className={`${
              showCrmPane ? 'lg:col-span-6' : 'lg:col-span-9'
            } flex flex-col bg-white border-r border-slate-200`}
          >
            {activeConversation ? (
              <>
                {/* Active Chat Header */}
                <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold text-xs">
                      {activeConversation.customerName.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h2 className="text-sm font-semibold text-slate-950">
                          {activeConversation.customerName}
                        </h2>
                        {activeConversation.metadataTags.map((tag) => {
                          const styles = getWhatsappTagStyles(tag.key);
                          return (
                            <button
                              key={tag.key}
                              type="button"
                              onClick={() =>
                                setSelectedTagFilter((prev) => (prev === tag.key ? 'all' : tag.key))
                              }
                              title={`Filter inbox by ${tag.label} (${tag.source === 'manual' ? 'Manual' : 'Auto-detected'})`}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium cursor-pointer transition-opacity hover:opacity-85 ${styles.badge}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${styles.dot}`} />
                              <span>{tag.label}</span>
                            </button>
                          );
                        })}
                        {activeConversation.escalated && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-red-100 text-red-800 rounded text-[10px] font-semibold">
                            <ShieldAlert className="w-3 h-3" />
                            Human Escalation
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-slate-500">
                        +{activeConversation.customerPhone} · {activeConversation.messageCount} messages
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium ${
                        activeConversation.serviceWindow.isOpen
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border border-amber-200'
                      }`}
                    >
                      <Clock className="w-3 h-3" />
                      {activeConversation.serviceWindow.isOpen
                        ? `24h Window: ${formatWindowRemaining(activeConversation.serviceWindow.remainingMinutes)}`
                        : '24h Window Closed (Template Only)'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowCrmPane((prev) => !prev)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 cursor-pointer"
                    >
                      <User className="w-3.5 h-3.5" />
                      <span>{showCrmPane ? 'Hide CRM' : 'Show CRM'}</span>
                    </button>
                  </div>
                </div>

                {/* Message History */}
                <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-slate-50/50 max-h-[360px]">
                  {activeMessages.map((m) => {
                    const isOut = m.direction === 'outbound';
                    return (
                      <div key={`${m.id}_${m.wamid || ''}`} className={`flex ${isOut ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[82%] rounded-lg px-3.5 py-2.5 text-xs shadow-xs space-y-1 ${
                            isOut
                              ? 'bg-emerald-600 text-white rounded-br-xs'
                              : 'bg-white text-slate-900 border border-slate-200 rounded-bl-xs'
                          }`}
                        >
                          {renderMessageTypeBadge(m)}
                          <p className="whitespace-pre-wrap leading-relaxed">{m.body}</p>
                          {m.status === 'failed' && m.statusError && (
                            <p className="text-[10px] text-red-100 bg-red-900/40 px-2 py-1 rounded">
                              {m.statusError}
                            </p>
                          )}
                          <div
                            className={`flex items-center justify-end gap-1.5 text-[10px] ${
                              isOut ? 'text-emerald-100' : 'text-slate-400'
                            }`}
                          >
                            {!isOut && m.intent && (
                              <span className="capitalize bg-slate-100 text-slate-600 px-1.5 rounded">
                                {m.intent.replace('_', ' ')}
                              </span>
                            )}
                            <span>{formatShortTime(m.createdAt)}</span>
                            {renderDeliveryIcon(m)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={chatEndRef} />
                </div>

                {/* AI-Powered WhatsApp Assistant Panel (Tamil + English with Human Approval) */}
                {latestInboundWithSuggestion?.aiSuggestion &&
                  latestInboundWithSuggestion.aiSuggestion.approvalStatus !== 'dismissed' && (
                    <div className="px-4 py-3 border-t border-slate-200 bg-emerald-50/50 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-emerald-700" />
                          <span className="text-xs font-semibold text-slate-900">
                            AI Assistant Suggested Reply
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700 capitalize">
                            Intent: {latestInboundWithSuggestion.aiSuggestion.intent.replace('_', ' ')}
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700 capitalize">
                            {latestInboundWithSuggestion.aiSuggestion.sentiment}
                          </span>
                          {latestInboundWithSuggestion.aiSuggestion.approvalStatus === 'approved_sent' && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-600 text-white font-medium">
                              Approved &amp; Sent
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <div className="inline-flex bg-white border border-slate-200 rounded p-0.5 text-[11px]">
                            <button
                              type="button"
                              onClick={() => setAiLangTab('ta')}
                              className={`px-2 py-0.5 rounded font-medium cursor-pointer ${
                                aiLangTab === 'ta' ? 'bg-emerald-600 text-white' : 'text-slate-600'
                              }`}
                            >
                              தமிழ் (Tamil)
                            </button>
                            <button
                              type="button"
                              onClick={() => setAiLangTab('en')}
                              className={`px-2 py-0.5 rounded font-medium cursor-pointer ${
                                aiLangTab === 'en' ? 'bg-emerald-600 text-white' : 'text-slate-600'
                              }`}
                            >
                              English
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleRegenerateAi()}
                            disabled={regeneratingAi}
                            className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                            title="Regenerate AI suggestion"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${regeneratingAi ? 'animate-spin' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDismissAi()}
                            className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                            title="Dismiss suggestion"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {latestInboundWithSuggestion.aiSuggestion.escalateToHuman && (
                        <div className="px-3 py-1.5 bg-red-50 border border-red-200 rounded text-[11px] text-red-800 flex items-center gap-2">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            <strong>Human Review Required:</strong>{' '}
                            {latestInboundWithSuggestion.aiSuggestion.escalationReason ||
                              'Complaint or sensitive message detected. Automated sending is blocked.'}
                          </span>
                        </div>
                      )}

                      <textarea
                        rows={2}
                        value={editableAiReply}
                        onChange={(e) => setEditableAiReply(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[10px] text-slate-500 flex items-center gap-1">
                          <Bot className="w-3 h-3" />
                          Default mode: Human approval required before sending ·{' '}
                          {latestInboundWithSuggestion.aiSuggestion.model || 'gemini-4-hydrogen'}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setComposerMode('text');
                              setMessageText(editableAiReply);
                            }}
                            className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                          >
                            Copy to Composer
                          </button>
                          {canManage && (
                            <button
                              type="button"
                              disabled={sending || !editableAiReply.trim()}
                              onClick={() =>
                                void handleDispatchMessage({
                                  mode: 'text',
                                  text: editableAiReply,
                                  approvedSuggestionMessageId: latestInboundWithSuggestion.id,
                                })
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded cursor-pointer disabled:opacity-50"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>{sending ? 'Sending...' : 'Approve & Send'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                {/* Composer */}
                {canManage && (
                  <div className="p-3 border-t border-slate-200 bg-white space-y-2.5">
                    {!activeConversation.serviceWindow.isOpen && composerMode !== 'template' && (
                      <div className="px-3 py-2 bg-amber-50 border border-amber-200 rounded text-[11px] text-amber-900 flex items-center justify-between gap-2">
                        <span>
                          24-hour customer service window is closed. Meta requires an approved WhatsApp template to initiate or reopen this thread.
                        </span>
                        <button
                          type="button"
                          onClick={() => setComposerMode('template')}
                          className="px-2 py-1 bg-amber-600 text-white rounded font-medium shrink-0 cursor-pointer"
                        >
                          Switch to Template
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1 text-[11px]">
                        {(
                          [
                            { id: 'text', label: 'Text' },
                            { id: 'template', label: 'Template' },
                            { id: 'image', label: 'Image' },
                            { id: 'document', label: 'Document' },
                            { id: 'audio', label: 'Audio' },
                            { id: 'interactive_buttons', label: 'Buttons' },
                          ] as const
                        ).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setComposerMode(m.id)}
                            className={`px-2 py-1 rounded font-medium cursor-pointer ${
                              composerMode === m.id
                                ? 'bg-slate-900 text-white'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isPromotional}
                          onChange={(e) => setIsPromotional(e.target.checked)}
                        />
                        <span>Promotional (requires opt-in)</span>
                      </label>
                    </div>

                    {composerMode === 'template' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <select
                          value={templateName}
                          onChange={(e) => {
                            const nextName = e.target.value;
                            setTemplateName(nextName);
                            const matched = availableTemplates.find((t) => t.name === nextName);
                            if (matched?.language) setTemplateLang(matched.language);
                          }}
                          className="sm:col-span-2 px-3 py-2 text-xs border border-slate-300 rounded-md"
                        >
                          {availableTemplates.map((t) => (
                            <option key={t.name} value={t.name}>
                              {t.label} ({t.name})
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={templateLang}
                          onChange={(e) => setTemplateLang(e.target.value)}
                          placeholder="en_US"
                          className="px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                        />
                      </div>
                    ) : composerMode === 'image' || composerMode === 'document' || composerMode === 'audio' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="url"
                          value={mediaUrl}
                          onChange={(e) => setMediaUrl(e.target.value)}
                          placeholder={`Public HTTPS ${composerMode} URL...`}
                          className="px-3 py-2 text-xs border border-slate-300 rounded-md"
                        />
                        {composerMode === 'document' ? (
                          <input
                            type="text"
                            value={filename}
                            onChange={(e) => setFilename(e.target.value)}
                            placeholder="Filename (e.g. menu.pdf)"
                            className="px-3 py-2 text-xs border border-slate-300 rounded-md"
                          />
                        ) : (
                          <input
                            type="text"
                            value={messageText}
                            onChange={(e) => setMessageText(e.target.value)}
                            placeholder="Optional caption..."
                            className="px-3 py-2 text-xs border border-slate-300 rounded-md"
                          />
                        )}
                      </div>
                    ) : composerMode === 'interactive_buttons' ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={messageText}
                          onChange={(e) => setMessageText(e.target.value)}
                          placeholder="Interactive message body (e.g. Would you like to confirm your table?)"
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={button1}
                            onChange={(e) => setButton1(e.target.value)}
                            placeholder="Button 1 label (max 20 chars)"
                            maxLength={20}
                            className="px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                          />
                          <input
                            type="text"
                            value={button2}
                            onChange={(e) => setButton2(e.target.value)}
                            placeholder="Button 2 label (max 20 chars)"
                            maxLength={20}
                            className="px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                          />
                        </div>
                      </div>
                    ) : null}

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleDispatchMessage({ mode: composerMode });
                      }}
                      className="flex items-center gap-2"
                    >
                      {composerMode === 'text' && (
                        <input
                          type="text"
                          value={messageText}
                          onChange={(e) => setMessageText(e.target.value)}
                          placeholder={`Reply to ${activeConversation.customerName} on WhatsApp...`}
                          className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                        />
                      )}
                      <button
                        type="submit"
                        disabled={
                          sending ||
                          (composerMode === 'text' && !messageText.trim()) ||
                          ((composerMode === 'image' ||
                            composerMode === 'document' ||
                            composerMode === 'audio') &&
                            !mediaUrl.trim())
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap ml-auto"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{sending ? 'Sending...' : composerMode === 'template' ? 'Send Template' : 'Send'}</span>
                      </button>
                    </form>
                  </div>
                )}
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2">
                <MessageSquare className="w-10 h-10 text-slate-300" />
                <p className="text-sm font-medium text-slate-700">Select a WhatsApp Conversation</p>
                <p className="text-xs text-slate-500 max-w-sm">
                  Incoming customer messages from Meta WhatsApp Business Cloud API (+91 78717 97171) appear here in real time with Tamil &amp; English AI reply drafts and CRM linking.
                </p>
              </div>
            )}
          </div>

          {/* Right Pane: Intent Tags & CRM Customer Details */}
          {showCrmPane && (
            <div className="lg:col-span-3 bg-slate-50/70 p-4 space-y-4 overflow-y-auto max-h-[680px]">
              {/* Intent Metadata Tags Panel */}
              {activeConversation && (
                <div className="bg-white border border-slate-200 rounded-md p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                      <Tag className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Intent Metadata Tags</span>
                    </div>
                    {canManage && activeConversation.hasManualTagOverride && (
                      <button
                        type="button"
                        disabled={updatingTags}
                        onClick={() =>
                          void handleUpdateConversationTag(activeConversation.customerPhone, {
                            resetAuto: true,
                          })
                        }
                        className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer disabled:opacity-50"
                        title="Restore automatically detected intent tags"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset Auto</span>
                      </button>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Automatically applied from detected customer intent to speed up inbox sorting and triage.
                  </p>

                  <div className="flex flex-wrap gap-1.5">
                    {activeConversation.metadataTags.map((tag) => {
                      const styles = getWhatsappTagStyles(tag.key);
                      const canRemove =
                        canManage &&
                        !(activeConversation.metadataTags.length === 1 && tag.key === 'general');
                      return (
                        <span
                          key={tag.key}
                          title={tag.reason || 'Detected from conversation intent'}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium ${styles.badge}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${styles.dot}`} />
                          <span>{tag.label}</span>
                          <span className="text-[9px] uppercase tracking-wide opacity-70">
                            {tag.source === 'manual' ? 'Manual' : 'Auto'}
                          </span>
                          {canRemove && (
                            <button
                              type="button"
                              disabled={updatingTags}
                              onClick={() =>
                                void handleUpdateConversationTag(
                                  activeConversation.customerPhone,
                                  { removeTag: tag.key }
                                )
                              }
                              className="ml-0.5 hover:opacity-70 cursor-pointer disabled:opacity-40"
                              aria-label={`Remove ${tag.label} tag`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </span>
                      );
                    })}
                  </div>

                  {canManage && (
                    <div className="pt-2 border-t border-slate-100 space-y-1.5">
                      <span className="block text-[10px] font-medium text-slate-500">
                        Add Tag Override
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {WHATSAPP_TAG_CATALOG.filter(
                          (def) =>
                            def.key !== 'general' &&
                            !activeConversation.metadataTags.some((t) => t.key === def.key)
                        ).map((def) => (
                          <button
                            key={def.key}
                            type="button"
                            disabled={updatingTags}
                            onClick={() =>
                              void handleUpdateConversationTag(activeConversation.customerPhone, {
                                addTag: def.key,
                              })
                            }
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[10px] font-medium text-slate-700 cursor-pointer disabled:opacity-50"
                          >
                            <Plus className="w-2.5 h-2.5 text-slate-500" />
                            <span>{def.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  <Users className="w-4 h-4 text-emerald-600" />
                  <span>Linked CRM Profile</span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('crm')}
                  className="text-[11px] font-medium text-emerald-700 hover:underline cursor-pointer"
                >
                  Open CRM →
                </button>
              </div>

              {activeConversation?.crm ? (
                <div className="space-y-3 text-xs">
                  <div className="bg-white border border-slate-200 rounded-md p-3 space-y-1.5">
                    <p className="font-semibold text-slate-950">{activeConversation.crm.customerName}</p>
                    <p className="font-mono text-[11px] text-slate-600">
                      +{activeConversation.crm.normalizedPhone}
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-medium capitalize">
                        Lead: {activeConversation.crm.leadStatus.replace('_', ' ')}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-medium capitalize">
                        Follow-up: {activeConversation.crm.followUpStatus}
                      </span>
                    </div>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-md p-3 space-y-2 text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-slate-500">First Contact</span>
                      <span className="font-mono text-slate-800">
                        {formatDateTime(activeConversation.crm.firstContactAt)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Last Contact</span>
                      <span className="font-mono text-slate-800">
                        {formatDateTime(activeConversation.crm.lastContactAt)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Promo Opt-In</span>
                      <span
                        className={`font-medium ${
                          activeConversation.crm.whatsappOptIn && !activeConversation.crm.doNotContact
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {activeConversation.crm.doNotContact
                          ? 'Do Not Contact'
                          : activeConversation.crm.whatsappOptIn
                            ? 'Opted In'
                            : 'Not Opted In'}
                      </span>
                    </div>
                  </div>

                  {activeConversation.crm.preferences.length > 0 && (
                    <div className="bg-white border border-slate-200 rounded-md p-3 space-y-1.5">
                      <p className="text-[11px] font-semibold text-slate-700">Preferences</p>
                      <div className="flex flex-wrap gap-1">
                        {activeConversation.crm.preferences.map((pref) => (
                          <span
                            key={pref}
                            className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] capitalize"
                          >
                            {pref}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {activeConversation.crm.enquiries.length > 0 && (
                    <div className="bg-white border border-slate-200 rounded-md p-3 space-y-1.5">
                      <p className="text-[11px] font-semibold text-slate-700">Recent Enquiries</p>
                      <ul className="space-y-1 text-[11px] text-slate-600 list-disc pl-4">
                        {activeConversation.crm.enquiries.slice(0, 4).map((e, idx) => (
                          <li key={idx} className="line-clamp-2">{e}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {activeConversation.crm.feedback.length > 0 && (
                    <div className="bg-white border border-slate-200 rounded-md p-3 space-y-1.5">
                      <p className="text-[11px] font-semibold text-slate-700">Feedback &amp; Issues</p>
                      <ul className="space-y-1 text-[11px] text-slate-600 list-disc pl-4">
                        {activeConversation.crm.feedback.slice(0, 4).map((f, idx) => (
                          <li key={idx} className="line-clamp-2">{f}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-white border border-slate-200 rounded-md p-4 text-xs text-slate-500">
                  CRM customer profile is automatically created or updated (by normalized phone, zero duplicates) on the first incoming WhatsApp message from this contact.
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
