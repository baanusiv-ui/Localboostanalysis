import React, { useCallback, useEffect, useState, useRef } from 'react';
import {
  ArrowUpDown,
  CheckCheck,
  FileText,
  MessageSquare,
  Phone,
  Plus,
  QrCode,
  RefreshCw,
  Send,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  deriveConversationMetadataTags,
  getWhatsappTagStyles,
  sortWhatsappConversations,
  WHATSAPP_TAG_CATALOG,
  type WhatsappConversationSortKey,
  type WhatsappMetadataTag,
  type WhatsappTagKey,
} from '../lib/whatsapp-tags';
import { WhatsAppQrGenerator } from './WhatsAppQrGenerator';

interface WhatsAppMessage {
  id: string | number;
  restaurantId: number;
  customerPhone: string;
  customerName: string;
  direction: 'inbound' | 'outbound';
  messageType: 'text' | 'template' | 'image';
  body: string;
  wamid?: string;
  deliveryMode?: 'meta_cloud_api' | 'inbox_sandbox' | 'meta_webhook' | 'simulated_inbound';
  status: string;
  intent?: string | null;
  escalated?: boolean;
  aiSuggestion?: {
    intent?: string | null;
    escalateToHuman?: boolean;
  } | null;
  createdAt: string;
}

interface MessageTemplate {
  id: string;
  title: string;
  category: string;
  body: string;
  isCustom?: boolean;
  useCount?: number;
  lastUsedAt?: string | null;
}

interface WhatsAppInboxCardProps {
  restaurantId: number;
  restaurantName: string;
  whatsappPhone?: string;
  canManage: boolean;
  refreshSignal?: number;
  onAutoReplyTriggered?: () => void;
}

const DEFAULT_TEMPLATES: MessageTemplate[] = [
  {
    id: 't-1',
    title: 'Table Booking Confirmation',
    category: 'Reservations',
    body: 'Vanakkam! Your table reservation at Paanagam is confirmed. We look forward to welcoming you and your guests!',
    useCount: 14,
    lastUsedAt: new Date(Date.now() - 3600000 * 2).toISOString(),
  },
  {
    id: 't-2',
    title: 'Takeaway Pickup ETA',
    category: 'Orders',
    body: 'Vanakkam! Your takeaway order is being freshly prepared in our kitchen and will be ready for pickup in 20-25 mins at our counter.',
    useCount: 28,
    lastUsedAt: new Date(Date.now() - 3600000 * 5).toISOString(),
  },
  {
    id: 't-3',
    title: 'Daily Chettinad Specials',
    category: 'Menu',
    body: "Today's Chef Specials at Paanagam: Mutton Sukka, Kozhi Milagu Varuval, Karimeen Pollichathu, and Elaneer Payasam. Would you like to reserve a portion?",
    useCount: 9,
    lastUsedAt: new Date(Date.now() - 3600000 * 24).toISOString(),
  },
  {
    id: 't-4',
    title: 'Operating Hours & Address',
    category: 'Info',
    body: 'Paanagam is open daily from 11:30 AM to 10:30 PM. Address: 45 Heritage Avenue, Anna Nagar East, Chennai. See you soon!',
    useCount: 42,
    lastUsedAt: new Date(Date.now() - 3600000 * 12).toISOString(),
  },
  {
    id: 't-5',
    title: 'Catering & Events Inquiry',
    category: 'Catering',
    body: 'Vanakkam! Thank you for inquiring about catering with Paanagam. Our hospitality manager will call you shortly with our authentic South Indian menu packages.',
    useCount: 6,
    lastUsedAt: new Date(Date.now() - 3600000 * 48).toISOString(),
  },
  {
    id: 't-6',
    title: 'Weekend Special Promo',
    category: 'Marketing',
    body: 'Vanakkam! Enjoy 15% off on your family feast this weekend at Paanagam. Show this message at the counter!',
    useCount: 19,
    lastUsedAt: new Date(Date.now() - 3600000 * 10).toISOString(),
  },
  {
    id: 't-7',
    title: 'Customer Feedback Support',
    category: 'Support',
    body: 'Vanakkam! We sincerely appreciate your feedback. Our guest relations manager is reviewing your note and will get back to you shortly.',
    useCount: 5,
    lastUsedAt: new Date(Date.now() - 3600000 * 36).toISOString(),
  },
  {
    id: 't-8',
    title: 'Summer Seasonal Festival',
    category: 'Seasonal',
    body: 'Vanakkam! Experience our special Chithirai Summer Elaneer Payasam & Tender Coconut Festival starting this Friday at Paanagam!',
    useCount: 11,
    lastUsedAt: new Date(Date.now() - 3600000 * 18).toISOString(),
  },
];

export function WhatsAppInboxCard({
  restaurantId,
  restaurantName,
  whatsappPhone = '+91 78717 97171',
  canManage,
  refreshSignal,
  onAutoReplyTriggered,
}: WhatsAppInboxCardProps) {
  const [messages, setMessages] = useState<WhatsAppMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [activePhone, setActivePhone] = useState<string>('');
  const [selectedTagFilter, setSelectedTagFilter] = useState<'all' | WhatsappTagKey>('all');
  const [sortBy, setSortBy] = useState<WhatsappConversationSortKey>('recent');
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{
    type: 'ok' | 'err';
    text: string;
    canRetrySandbox?: { phone: string; text: string };
  } | null>(null);

  // Message Templates state
  const [templates, setTemplates] = useState<MessageTemplate[]>(() => {
    try {
      const saved = localStorage.getItem(`paanagam_wa_templates_${restaurantId}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // fallback
    }
    return DEFAULT_TEMPLATES;
  });
  const [showTemplatesModal, setShowTemplatesModal] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [newTemplateTitle, setNewTemplateTitle] = useState('');
  const [newTemplateCategory, setNewTemplateCategory] = useState('Marketing');
  const [newTemplateBody, setNewTemplateBody] = useState('');
  const [templateSearch, setTemplateSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');

  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [isTabVisible, setIsTabVisible] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.visibilityState === 'visible' : true
  );

  const chatEndRef = useRef<HTMLDivElement>(null);
  const isFetchingRef = useRef<boolean>(false);
  const isMountedRef = useRef<boolean>(true);
  const prevMessageCountRef = useRef<number>(0);
  const onAutoReplyTriggeredRef = useRef(onAutoReplyTriggered);

  useEffect(() => {
    onAutoReplyTriggeredRef.current = onAutoReplyTriggered;
  }, [onAutoReplyTriggered]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(`paanagam_wa_templates_${restaurantId}`, JSON.stringify(templates));
    } catch {
      // ignore
    }
  }, [templates, restaurantId]);

  useEffect(() => {
    setActivePhone('');
    setStatusNotice(null);
    prevMessageCountRef.current = 0;
  }, [restaurantId]);

  const fetchMessages = useCallback(
    async (manual = false) => {
      if (isFetchingRef.current) return;
      if (!manual && typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      isFetchingRef.current = true;
      if (manual) {
        setLoading(true);
      }
      try {
        const res = await apiRequest<{ messages: WhatsAppMessage[] }>(
          `/api/v1/restaurants/${restaurantId}/whatsapp/messages`
        );
        if (!isMountedRef.current) return;
        const list = Array.isArray(res?.messages) ? res.messages : [];
        const previousCount = prevMessageCountRef.current;
        prevMessageCountRef.current = list.length;

        setMessages(list);
        setLastSyncedAt(new Date().toISOString());

        if (list.length > 0) {
          setActivePhone((prev) => prev || list[list.length - 1].customerPhone);
        }
        if (previousCount > 0 && list.length > previousCount) {
          onAutoReplyTriggeredRef.current?.();
        }
        if (manual) {
          setStatusNotice((prev) => (prev?.type === 'err' && !prev.canRetrySandbox ? null : prev));
        }
      } catch (err: any) {
        if (!isMountedRef.current) return;
        const msg = String(err?.message || '');
        const isTransientNetworkError =
          err?.name === 'AbortError' ||
          /failed to fetch|networkerror|load failed/i.test(msg);

        if (manual && !isTransientNetworkError) {
          setStatusNotice({
            type: 'err',
            text: msg || 'Failed to load WhatsApp messages.',
          });
        }
      } finally {
        isFetchingRef.current = false;
        if (isMountedRef.current && manual) {
          setLoading(false);
        }
      }
    },
    [restaurantId]
  );

  // Automatic 60-second background polling that pauses when tab/browser is hidden (conserves Firestore quota)
  useEffect(() => {
    void fetchMessages(false);

    const interval = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void fetchMessages(false);
      }
    }, 60000);

    const handleVisibilityChange = () => {
      const visible = document.visibilityState === 'visible';
      setIsTabVisible(visible);
      if (visible) {
        void fetchMessages(false);
      }
    };

    const handleWindowFocus = () => {
      setIsTabVisible(true);
      void fetchMessages(false);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleWindowFocus);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [fetchMessages, refreshSignal]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activePhone]);

  // Group messages by customer phone & auto-apply intent metadata tags
  const conversations = messages.reduce((acc, msg) => {
    const phone = msg.customerPhone || 'unknown';
    if (!acc[phone]) {
      acc[phone] = {
        customerPhone: phone,
        customerName: msg.customerName || phone,
        messages: [],
        lastAt: msg.createdAt,
        lastMessageAt: msg.createdAt,
      };
    }
    acc[phone].messages.push(msg);
    if (new Date(msg.createdAt).getTime() > new Date(acc[phone].lastAt).getTime()) {
      acc[phone].lastAt = msg.createdAt;
      acc[phone].lastMessageAt = msg.createdAt;
      acc[phone].customerName = msg.customerName || phone;
    }
    return acc;
  }, {} as Record<string, { customerPhone: string; customerName: string; messages: WhatsAppMessage[]; lastAt: string; lastMessageAt: string }>);

  const enrichedConversations: Array<{
    customerPhone: string;
    customerName: string;
    messages: WhatsAppMessage[];
    lastAt: string;
    lastMessageAt: string;
    primaryTag: WhatsappMetadataTag;
    metadataTags: WhatsappMetadataTag[];
    intentPriority: number;
  }> = Object.values(conversations).map((conv) => {
    const derived = deriveConversationMetadataTags({ messages: conv.messages });
    return {
      ...conv,
      primaryTag: derived.primaryTag,
      metadataTags: derived.tags,
      intentPriority: derived.intentPriority,
    };
  });

  const tagCounts = new Map<WhatsappTagKey, number>();
  for (const def of WHATSAPP_TAG_CATALOG) {
    tagCounts.set(def.key, 0);
  }
  for (const conv of enrichedConversations) {
    for (const tag of conv.metadataTags) {
      tagCounts.set(tag.key, (tagCounts.get(tag.key) || 0) + 1);
    }
  }

  const conversationList = sortWhatsappConversations(
    enrichedConversations.filter(
      (conv) =>
        selectedTagFilter === 'all' ||
        conv.metadataTags.some((t) => t.key === selectedTagFilter)
    ),
    sortBy
  );

  const activeConversation =
    enrichedConversations.find((c) => c.customerPhone === activePhone) ||
    conversationList[0] ||
    null;
  const activeChatMessages = activeConversation
    ? [...activeConversation.messages].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      )
    : [];

  const dispatchReply = async (phone: string, text: string, forceSandbox = false) => {
    setSending(true);
    setStatusNotice(null);
    try {
      const sendRes = await apiRequest<{
        sent: boolean;
        deliveryMode?: 'meta_cloud_api' | 'inbox_sandbox';
        warning?: string;
        message?: WhatsAppMessage;
      }>(`/api/v1/restaurants/${restaurantId}/whatsapp/send`, {
        method: 'POST',
        body: JSON.stringify({
          recipientPhone: phone,
          messageText: text,
          mode: 'text',
          confirmOwnerSend: true,
          forceSandbox,
        }),
      });
      setReplyText('');
      await fetchMessages(true);
      if (sendRes?.deliveryMode === 'inbox_sandbox') {
        setStatusNotice({
          type: 'ok',
          text:
            sendRes.warning ||
            `Saved reply to +${phone} in Live Inbox sandbox (configure Meta Cloud API credentials below for live external delivery).`,
        });
      } else {
        setStatusNotice({
          type: 'ok',
          text: `WhatsApp message dispatched via Meta Cloud API to +${phone}${sendRes?.message?.wamid ? ` (${sendRes.message.wamid})` : ''}.`,
        });
      }
    } catch (err: any) {
      const isMetaAuth =
        err?.code === 'META_CLOUD_API_AUTH_ERROR' ||
        /meta whatsapp cloud api/i.test(String(err?.message || ''));
      setStatusNotice({
        type: 'err',
        text: err?.message || 'Failed to send WhatsApp message.',
        ...(isMetaAuth ? { canRetrySandbox: { phone, text } } : {}),
      });
    } finally {
      setSending(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = replyText.trim();
    const phone = activePhone || (conversationList[0] && conversationList[0].customerPhone);
    if (!text || !phone || !canManage) return;
    await dispatchReply(phone, text, false);
  };

  const handleAddTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTemplateTitle.trim() || !newTemplateBody.trim()) return;
    const newItem: MessageTemplate = {
      id: `custom-${Date.now()}`,
      title: newTemplateTitle.trim(),
      category: newTemplateCategory.trim() || 'Marketing',
      body: newTemplateBody.trim(),
      isCustom: true,
      useCount: 0,
      lastUsedAt: null,
    };
    setTemplates([newItem, ...templates]);
    setNewTemplateTitle('');
    setNewTemplateBody('');
    setStatusNotice({ type: 'ok', text: `Saved template "${newItem.title}".` });
  };

  const handleDeleteTemplate = (id: string) => {
    setTemplates(templates.filter((t) => t.id !== id));
  };

  const handleInsertTemplate = (id: string, templateBody: string) => {
    setReplyText((prev) => (prev ? `${prev}\n${templateBody}` : templateBody));
    setTemplates((prevTemplates) =>
      prevTemplates.map((t) =>
        t.id === id
          ? {
              ...t,
              useCount: (t.useCount || 0) + 1,
              lastUsedAt: new Date().toISOString(),
            }
          : t
      )
    );
    setShowTemplatesModal(false);
  };

  const availableCategories = ['All', 'Marketing', 'Support', 'Seasonal', 'Reservations', 'Orders', 'Menu', 'Catering', 'Info'];

  const filteredTemplates = templates.filter((t) => {
    const matchesCat = selectedCategory === 'All' || t.category.toLowerCase() === selectedCategory.toLowerCase();
    const q = templateSearch.trim().toLowerCase();
    const matchesQuery =
      !q ||
      t.title.toLowerCase().includes(q) ||
      t.body.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q);
    return matchesCat && matchesQuery;
  });

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0">
            <MessageSquare className="w-5 h-5 text-emerald-600" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-950">
                WhatsApp Live Inbox &amp; Chat Console
              </h3>
              <span className="text-xs text-emerald-700 font-medium">
                · {isTabVisible ? 'Auto-sync every 60s' : 'Polling paused (tab hidden)'}
              </span>
              {lastSyncedAt && (
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  · Synced {new Date(lastSyncedAt).toLocaleTimeString()}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Receive customer queries, reservations, and takeaway requests directly in your dashboard.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowQrModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <QrCode className="w-3.5 h-3.5 text-emerald-600" />
            <span>Chat QR Code</span>
          </button>
          <button
            type="button"
            onClick={() => setShowTemplatesModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5 text-emerald-600" />
            <span>Message Templates ({templates.length})</span>
          </button>
          <button
            type="button"
            onClick={() => fetchMessages(true)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {statusNotice && (
        <div
          className={`p-2.5 rounded-md border text-xs flex flex-wrap items-center justify-between gap-2 ${
            statusNotice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <span className="flex-1 min-w-[200px]">{statusNotice.text}</span>
          <div className="flex items-center gap-2 shrink-0">
            {statusNotice.canRetrySandbox && (
              <button
                type="button"
                disabled={sending}
                onClick={() =>
                  void dispatchReply(
                    statusNotice.canRetrySandbox!.phone,
                    statusNotice.canRetrySandbox!.text,
                    true
                  )
                }
                className="px-2.5 py-1 text-[11px] font-medium bg-white border border-red-300 text-red-900 rounded hover:bg-red-100 cursor-pointer"
              >
                Save in Live Sandbox
              </button>
            )}
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              className="text-[10px] underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Split Chat Inbox UI */}
      <div className="grid grid-cols-1 md:grid-cols-3 border border-slate-200 rounded-lg overflow-hidden min-h-[380px]">
        {/* Conversations Sidebar */}
        <div className="border-r border-slate-200 bg-slate-50 flex flex-col">
          <div className="p-3 border-b border-slate-200 bg-white space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                Conversations <span className="font-mono tabular-nums">({conversationList.length})</span>
              </span>
              <div className="inline-flex items-center gap-1 min-w-0">
                <ArrowUpDown className="w-3 h-3 text-slate-400 shrink-0" />
                <select
                  aria-label="Sort conversations"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as WhatsappConversationSortKey)}
                  className="text-[10px] font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5 cursor-pointer"
                >
                  <option value="recent">Recent</option>
                  <option value="intent_priority">Intent Priority</option>
                  <option value="tag_alpha">Tag (A–Z)</option>
                </select>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <Tag className="w-3 h-3 text-slate-400 shrink-0" />
              <button
                type="button"
                onClick={() => setSelectedTagFilter('all')}
                className={`px-1.5 py-0.5 rounded border text-[10px] font-medium cursor-pointer whitespace-nowrap ${
                  selectedTagFilter === 'all'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                All
              </button>
              {WHATSAPP_TAG_CATALOG.filter(
                (def) =>
                  def.key === 'support' ||
                  def.key === 'reservation' ||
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
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium cursor-pointer whitespace-nowrap ${
                      isSelected ? styles.activeFilter : styles.badge
                    }`}
                  >
                    <span>{def.label}</span>
                    <span className="font-mono tabular-nums opacity-80">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 max-h-[360px]">
            {conversationList.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                {enrichedConversations.length === 0
                  ? 'No conversations yet. Connect your Meta WhatsApp webhook to receive live customer inquiries.'
                  : 'No conversations match the selected intent tag.'}
              </div>
            ) : (
              conversationList.map((conv) => {
                const isActive = conv.customerPhone === (activePhone || activeConversation?.customerPhone);
                const lastMsg = conv.messages[conv.messages.length - 1];
                return (
                  <button
                    key={conv.customerPhone}
                    type="button"
                    onClick={() => setActivePhone(conv.customerPhone)}
                    className={`w-full text-left p-3 hover:bg-white transition-colors cursor-pointer flex items-start gap-2.5 ${
                      isActive ? 'bg-white border-l-4 border-emerald-600 shadow-xs' : ''
                    }`}
                  >
                    <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center text-slate-700 font-bold text-xs shrink-0">
                      {conv.customerName.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <p className="text-xs font-semibold text-slate-900 truncate">
                          {conv.customerName}
                        </p>
                        <span className="text-[10px] text-slate-400 shrink-0">
                          {new Date(conv.lastAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 truncate">
                        {lastMsg?.direction === 'outbound' ? 'You: ' : ''}
                        {lastMsg?.body || 'Attachment'}
                      </p>
                      <div className="flex flex-wrap items-center gap-1">
                        {conv.metadataTags.slice(0, 2).map((tag) => {
                          const styles = getWhatsappTagStyles(tag.key);
                          return (
                            <span
                              key={tag.key}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded border text-[9px] font-medium ${styles.badge}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${styles.dot}`} />
                              <span>{tag.label}</span>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Active Chat Pane */}
        <div className="md:col-span-2 flex flex-col bg-white">
          {activeConversation ? (
            <>
              {/* Chat Header */}
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold text-xs">
                    {activeConversation.customerName.charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h4 className="text-xs font-semibold text-slate-900">
                        {activeConversation.customerName}
                      </h4>
                      {activeConversation.metadataTags.map((tag) => {
                        const styles = getWhatsappTagStyles(tag.key);
                        return (
                          <span
                            key={tag.key}
                            className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded border text-[9px] font-medium ${styles.badge}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${styles.dot}`} />
                            <span>{tag.label}</span>
                          </span>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-slate-500 font-mono">
                      +{activeConversation.customerPhone}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowTemplatesModal(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded cursor-pointer"
                  >
                    <FileText className="w-3 h-3" />
                    <span>Templates</span>
                  </button>
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-medium">
                    <Phone className="w-3 h-3" />
                    <span>WhatsApp</span>
                  </span>
                </div>
              </div>

              {/* Message List */}
              <div className="flex-1 p-4 overflow-y-auto space-y-3 max-h-[300px] bg-slate-50/50">
                {activeChatMessages.map((m) => {
                  const isOut = m.direction === 'outbound';
                  return (
                    <div
                      key={m.id}
                      className={`flex ${isOut ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[80%] rounded-lg px-3.5 py-2 text-xs shadow-xs space-y-1 ${
                          isOut
                            ? 'bg-emerald-600 text-white rounded-br-xs'
                            : 'bg-white text-slate-900 border border-slate-200 rounded-bl-xs'
                        }`}
                      >
                        <p className="whitespace-pre-wrap leading-relaxed">{m.body}</p>
                        <div
                          className={`flex items-center justify-end gap-1.5 text-[10px] ${
                            isOut ? 'text-emerald-100' : 'text-slate-400'
                          }`}
                        >
                          {isOut && (
                            <span className="opacity-90">
                              {m.status === 'sandbox_queued' || m.deliveryMode === 'inbox_sandbox'
                                ? 'Sandbox'
                                : 'Meta Sent'}
                            </span>
                          )}
                          <span>
                            {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                          {isOut && <CheckCheck className="w-3 h-3 text-emerald-200" />}
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div ref={chatEndRef} />
              </div>

              {/* Reply Input Bar */}
              {canManage && (
                <form onSubmit={handleSend} className="p-3 border-t border-slate-200 bg-white flex items-center gap-2">
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={`Reply to ${activeConversation.customerName} via WhatsApp or pick template...`}
                    className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="submit"
                    disabled={sending || !replyText.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{sending ? 'Sending...' : 'Send'}</span>
                  </button>
                </form>
              )}
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-xs text-slate-500">
              <MessageSquare className="w-8 h-8 text-slate-300 mb-2" />
              <p className="font-medium text-slate-700">Select a conversation</p>
              <p className="text-slate-400 mt-1">Incoming customer messages will appear here in real time.</p>
            </div>
          )}
        </div>
      </div>

      {/* Message Templates Manager & Quick Picker Modal */}
      {showTemplatesModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-emerald-600" />
                <h3 className="text-sm font-semibold text-slate-900">
                  WhatsApp Message Templates &amp; Quick Responses
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowTemplatesModal(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              <p className="text-xs text-slate-600">
                Save and organize frequent responses by category (Marketing, Support, Seasonal, Reservations, etc.). Tracks usage count and last used timestamp.
              </p>

              {/* Add New Template Form */}
              <form onSubmit={handleAddTemplate} className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
                <h4 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <Plus className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Create New Response Template</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">Template Title</label>
                    <input
                      type="text"
                      required
                      value={newTemplateTitle}
                      onChange={(e) => setNewTemplateTitle(e.target.value)}
                      placeholder="e.g. Weekend Buffet Notice"
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">Category Type</label>
                    <select
                      value={newTemplateCategory}
                      onChange={(e) => setNewTemplateCategory(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                    >
                      <option value="Marketing">Marketing</option>
                      <option value="Support">Support</option>
                      <option value="Seasonal">Seasonal</option>
                      <option value="Reservations">Reservations</option>
                      <option value="Orders">Orders</option>
                      <option value="Menu">Menu</option>
                      <option value="Catering">Catering</option>
                      <option value="Info">Info</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Template Body</label>
                  <textarea
                    required
                    rows={2}
                    value={newTemplateBody}
                    onChange={(e) => setNewTemplateBody(e.target.value)}
                    placeholder="Vanakkam! Enter response text..."
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-md cursor-pointer"
                  >
                    Save Template
                  </button>
                </div>
              </form>

              {/* Category Filtering System & Search */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <h4 className="text-xs font-semibold text-slate-900">
                    Saved Templates ({filteredTemplates.length})
                  </h4>
                  <input
                    type="text"
                    value={templateSearch}
                    onChange={(e) => setTemplateSearch(e.target.value)}
                    placeholder="Search templates..."
                    className="px-3 py-1 text-xs border border-slate-300 rounded-md w-full sm:w-48"
                  />
                </div>

                {/* Category Filter Pills */}
                <div className="flex flex-wrap items-center gap-1.5 pb-1">
                  {availableCategories.map((cat) => {
                    const active = selectedCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedCategory(cat)}
                        className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer transition-colors ${
                          active
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-2 max-h-[260px] overflow-y-auto">
                  {filteredTemplates.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      No templates found matching category &ldquo;{selectedCategory}&rdquo; or search query.
                    </div>
                  ) : (
                    filteredTemplates.map((t) => (
                      <div
                        key={t.id}
                        className="p-3 border border-slate-200 rounded-lg hover:border-emerald-300 bg-white flex items-start justify-between gap-3 transition-colors"
                      >
                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-slate-900">{t.title}</span>
                            <span className="inline-flex px-2 py-0.5 rounded text-[10px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200">
                              {t.category}
                            </span>
                            {t.isCustom && (
                              <span className="inline-flex px-1.5 py-0.5 rounded text-[9px] bg-slate-100 text-slate-700">
                                Custom
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-600 whitespace-pre-wrap leading-relaxed">
                            {t.body}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 pt-1">
                            <span className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-slate-700 font-medium">
                              Used {t.useCount || 0} {t.useCount === 1 ? 'time' : 'times'}
                            </span>
                            <span>·</span>
                            <span>
                              Last Used:{' '}
                              {t.lastUsedAt
                                ? new Date(t.lastUsedAt).toLocaleString([], {
                                    month: 'short',
                                    day: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })
                                : 'Never'}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleInsertTemplate(t.id, t.body)}
                            className="px-3 py-1 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded cursor-pointer"
                          >
                            Use
                          </button>
                          {t.isCustom && (
                            <button
                              type="button"
                              onClick={() => handleDeleteTemplate(t.id)}
                              className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                              title="Delete template"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setShowTemplatesModal(false)}
                className="px-4 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      {/* WhatsApp Customer Chat QR Code Modal */}
      {showQrModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <QrCode className="w-5 h-5 text-emerald-600" />
                <h3 className="text-sm font-semibold text-slate-900">
                  WhatsApp Customer Chat QR Code — {restaurantName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto flex-1">
              <WhatsAppQrGenerator
                restaurantName={restaurantName}
                initialPhone={whatsappPhone}
                compact
              />
            </div>
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="px-4 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
