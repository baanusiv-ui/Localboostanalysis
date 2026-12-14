import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Database,
  Lock,
  MessageSquare,
  Package,
  RefreshCw,
  Send,
  Sparkles,
  Star,
  TrendingDown,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';

interface DiscoveredCollectionStatus {
  collectionName: string;
  firestorePath: string;
  category:
    | 'sales_and_orders'
    | 'costs_expenses_profit'
    | 'stock_and_inventory'
    | 'meta_review_sentiment'
    | 'gmb_review_sentiment';
  categoryLabel: string;
  documentCount: number;
  hasData: boolean;
  description: string;
}

interface DashboardAgentSuggestion {
  category: 'cut_costs' | 'restock' | 'fix_negative_reviews';
  titleTamil: string;
  titleEnglish: string;
  actionTamil: string;
  actionEnglish: string;
  evidence: string;
}

interface DashboardAgentChatResponse {
  answerTamil: string;
  answerEnglish: string;
  missingDataNotes: string[];
  citedMetrics: string[];
  suggestions: DashboardAgentSuggestion[];
  collectionsFound: DiscoveredCollectionStatus[];
  modelUsed: string;
  readOnlyEnforced: true;
  generatedAt: string;
}

interface DashboardAgentContextResponse {
  restaurantId: number;
  restaurantName: string;
  generatedAt: string;
  readOnlyEnforced: true;
  collectionsFound: DiscoveredCollectionStatus[];
}

interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  questionText?: string;
  answerTamil?: string;
  answerEnglish?: string;
  missingDataNotes?: string[];
  citedMetrics?: string[];
  suggestions?: DashboardAgentSuggestion[];
  timestamp: string;
}

interface OwnerDashboardChatWidgetProps {
  restaurantId: number;
  restaurantName: string;
  userRole: 'owner' | 'manager' | 'operator';
  /** Incremented by the shell's header button (phones/tablets, where the floating launcher is hidden). */
  openSignal?: number;
}

const QUICK_PROMPTS: Array<{
  id: string;
  label: string;
  question: string;
}> = [
  {
    id: 'sales',
    label: 'Sales & Orders / விற்பனை',
    question:
      'What are our total sales, order count, average order value, and top-selling items?',
  },
  {
    id: 'profit',
    label: 'Costs & Profit / செலவு & லாபம்',
    question:
      'What are our operating expenses, ingredient costs, and estimated net profit?',
  },
  {
    id: 'stock',
    label: 'Stock & Wastage / இருப்பு',
    question:
      'Which stock or inventory items are low, depleted, or showing wastage?',
  },
  {
    id: 'reviews',
    label: 'Meta & GMB Reviews / விமர்சனங்கள்',
    question:
      'What is the customer sentiment and top complaints across Meta and Google Business Profile (GMB) reviews?',
  },
];

function getSuggestionMeta(category: DashboardAgentSuggestion['category']) {
  switch (category) {
    case 'cut_costs':
      return {
        badgeEn: 'Cut Costs',
        badgeTa: 'செலவு குறைப்பு',
        badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
        Icon: TrendingDown,
      };
    case 'restock':
      return {
        badgeEn: 'Restock',
        badgeTa: 'இருப்பு நிரப்புதல்',
        badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
        Icon: Package,
      };
    case 'fix_negative_reviews':
    default:
      return {
        badgeEn: 'Fix Reviews',
        badgeTa: 'விமர்சனத் தீர்வு',
        badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
        Icon: Star,
      };
  }
}

export function OwnerDashboardChatWidget({
  restaurantId,
  restaurantName,
  userRole,
  openSignal = 0,
}: OwnerDashboardChatWidgetProps) {
  const [isOpen, setIsOpen] = useState(false);
  useEffect(() => {
    if (openSignal > 0) setIsOpen(true);
  }, [openSignal]);
  const [showCollectionsDrawer, setShowCollectionsDrawer] = useState(false);
  const [collections, setCollections] = useState<DiscoveredCollectionStatus[]>([]);
  const [loadingContext, setLoadingContext] = useState(false);
  const [asking, setAsking] = useState(false);
  const [inputQuestion, setInputQuestion] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const loadCollectionsContext = useCallback(async () => {
    if (userRole !== 'owner' || !restaurantId) return;
    setLoadingContext(true);
    try {
      const res = await apiRequest<DashboardAgentContextResponse>(
        `/api/v1/restaurants/${restaurantId}/owner-chat/context`
      );
      if (Array.isArray(res?.collectionsFound)) {
        setCollections(res.collectionsFound);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Unable to load Firestore collections.');
    } finally {
      setLoadingContext(false);
    }
  }, [restaurantId, userRole]);

  useEffect(() => {
    if (isOpen && collections.length === 0) {
      void loadCollectionsContext();
    }
  }, [isOpen, collections.length, loadCollectionsContext]);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen, asking]);

  // Strictly render only for the authenticated owner
  if (userRole !== 'owner') {
    return null;
  }

  const handleAskQuestion = async (rawQuestion: string) => {
    const clean = rawQuestion.trim();
    if (!clean || asking) return;

    setErrorMessage(null);
    setInputQuestion('');

    const userMsg: ChatMessageItem = {
      id: `u_${Date.now()}`,
      role: 'user',
      questionText: clean,
      timestamp: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
    };

    const historyForApi = messages.slice(-6).map((m) => ({
      role: m.role,
      text:
        m.role === 'user'
          ? m.questionText || ''
          : `${m.answerTamil || ''} ${m.answerEnglish || ''}`.trim(),
    }));

    setMessages((prev) => [...prev, userMsg]);
    setAsking(true);

    try {
      const res = await apiRequest<DashboardAgentChatResponse>(
        `/api/v1/restaurants/${restaurantId}/owner-chat/ask`,
        {
          method: 'POST',
          body: JSON.stringify({
            question: clean,
            history: historyForApi,
          }),
        }
      );

      if (Array.isArray(res.collectionsFound)) {
        setCollections(res.collectionsFound);
      }

      const assistantMsg: ChatMessageItem = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        answerTamil: res.answerTamil,
        answerEnglish: res.answerEnglish,
        missingDataNotes: res.missingDataNotes || [],
        citedMetrics: res.citedMetrics || [],
        suggestions: res.suggestions || [],
        timestamp: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        }),
      };

      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err: any) {
      setErrorMessage(
        err?.message ||
          'Gemini server-side request failed. Check your API key in Settings > Secrets.'
      );
    } finally {
      setAsking(false);
    }
  };

  const activeCollectionsCount = collections.filter((c) => c.hasData).length;

  return (
    <div className="fixed bottom-20 right-4 lg:bottom-5 lg:right-5 z-50 flex flex-col items-end">
      {/* Chat Panel */}
      {isOpen && (
        <div
          role="dialog"
          aria-label="Owner Dashboard AI Chat Agent"
          className="mb-3 w-[380px] sm:w-[440px] max-w-[calc(100vw-24px)] max-h-[calc(100vh-148px)] lg:max-h-[calc(100vh-110px)] bg-white border border-slate-200 rounded-xl shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="bg-[#3B261C] text-[#FFF8E7] px-4 py-3 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#D6A437]/20 border border-[#D6A437]/40 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-[#D6A437]" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="text-sm font-semibold text-[#FFF8E7] truncate">
                    Paanagam Intelligence AI (தமிழ் &amp; EN)
                  </h3>
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono text-[#D6A437]">
                    <Lock className="w-2.5 h-2.5" />
                    READ-ONLY
                  </span>
                </div>
                <p className="text-[11px] text-[#D4C2AD] truncate">
                  {restaurantName} · Server-Side Gemini · Owner Only
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void loadCollectionsContext()}
                disabled={loadingContext}
                title="Refresh read-only Firestore data"
                className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loadingContext ? 'animate-spin' : ''}`}
                />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close Owner Chat Agent"
                className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Read-Only Firestore Collections Inventory Bar */}
          <div className="bg-slate-50 border-b border-slate-200 px-3.5 py-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowCollectionsDrawer((prev) => !prev)}
              className="w-full flex items-center justify-between text-left text-xs text-slate-700 hover:text-slate-900 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Database className="w-3.5 h-3.5 text-slate-600" />
                <span>
                  Firestore Collections Found ({activeCollectionsCount}/
                  {collections.length || 13} with data)
                </span>
              </span>
              {showCollectionsDrawer ? (
                <ChevronUp className="w-3.5 h-3.5 text-slate-500" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
              )}
            </button>

            {showCollectionsDrawer && (
              <div className="mt-2 pt-2 border-t border-slate-200 max-h-44 overflow-y-auto space-y-1.5 text-[11px]">
                {collections.map((col, idx) => (
                  <div
                    key={`${col.collectionName}-${idx}`}
                    className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded px-2 py-1"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-[10.5px] font-semibold text-slate-800 truncate">
                        {col.collectionName}
                      </p>
                      <p className="text-[10px] text-slate-500 truncate">
                        {col.categoryLabel}
                      </p>
                    </div>
                    <span
                      className={`font-mono text-[10px] px-1.5 py-0.5 rounded shrink-0 ${
                        col.hasData
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {col.documentCount} docs
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Messages Stream */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-slate-50/60 min-h-[270px] max-h-[420px]">
            {messages.length === 0 && (
              <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5 text-xs">
                <p className="font-semibold text-slate-900">
                  வணக்கம்! Ask anything about your live restaurant data:
                </p>
                <p className="text-slate-600 leading-relaxed">
                  I read your Firebase database (Sales &amp; Orders, Costs &amp; Profit,
                  Stock &amp; Inventory, Meta Reviews, and GMB Reviews) in{' '}
                  <span className="font-semibold text-slate-800">read-only mode</span> and
                  reply in <span className="font-semibold text-slate-800">Tamil &amp; English</span>{' '}
                  with 1–3 practical actions.
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => void handleAskQuestion(q.question)}
                      disabled={asking}
                      className="px-2.5 py-1.5 text-[11px] font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-md transition-colors cursor-pointer text-left"
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) =>
              msg.role === 'user' ? (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] bg-slate-900 text-white rounded-lg px-3 py-2 text-xs shadow-xs">
                    <p>{msg.questionText}</p>
                    <p className="text-[10px] text-slate-400 mt-1 text-right font-mono">
                      {msg.timestamp}
                    </p>
                  </div>
                </div>
              ) : (
                <div
                  key={msg.id}
                  className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-3 text-xs shadow-xs"
                >
                  {/* Tamil Answer */}
                  <div className="space-y-1">
                    <span className="inline-block text-[10px] font-semibold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                      தமிழ் (Tamil)
                    </span>
                    <p className="text-slate-900 leading-relaxed font-medium">
                      {msg.answerTamil}
                    </p>
                  </div>

                  {/* English Answer */}
                  <div className="space-y-1 pt-2 border-t border-slate-100">
                    <span className="inline-block text-[10px] font-semibold uppercase tracking-wider text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded">
                      English
                    </span>
                    <p className="text-slate-800 leading-relaxed">
                      {msg.answerEnglish}
                    </p>
                  </div>

                  {/* Missing Data Notice (if any) */}
                  {msg.missingDataNotes && msg.missingDataNotes.length > 0 && (
                    <div className="bg-amber-50/80 border border-amber-200 rounded-md p-2 text-[11px] text-amber-900 space-y-0.5">
                      <p className="font-semibold">
                        Missing Data Note / விடுபட்ட தரவு:
                      </p>
                      <ul className="list-disc list-inside space-y-0.5">
                        {msg.missingDataNotes.map((note, idx) => (
                          <li key={idx}>{note}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* 1-3 Practical Suggestions */}
                  {msg.suggestions && msg.suggestions.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 space-y-2">
                      <p className="text-[11px] font-semibold text-slate-700">
                        Practical Suggestions / நடைமுறை பரிந்துரைகள் (
                        {msg.suggestions.length}):
                      </p>
                      <div className="space-y-2">
                        {msg.suggestions.map((sug, idx) => {
                          const meta = getSuggestionMeta(sug.category);
                          const IconComp = meta.Icon;
                          return (
                            <div
                              key={idx}
                              className="bg-slate-50 border border-slate-200 rounded-md p-2.5 space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium border rounded ${meta.badgeClass}`}
                                >
                                  <IconComp className="w-3 h-3" />
                                  <span>
                                    {meta.badgeTa} · {meta.badgeEn}
                                  </span>
                                </span>
                                <span className="font-mono text-[10px] text-slate-500 truncate max-w-[160px]">
                                  {sug.evidence}
                                </span>
                              </div>
                              <p className="text-[11.5px] font-semibold text-slate-900">
                                {sug.titleTamil} / {sug.titleEnglish}
                              </p>
                              <p className="text-[11px] text-slate-800">
                                {sug.actionTamil}
                              </p>
                              <p className="text-[11px] text-slate-600">
                                {sug.actionEnglish}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1 text-[10px] text-slate-400 font-mono">
                    <span>Read-only Firestore verified</span>
                    <span>{msg.timestamp}</span>
                  </div>
                </div>
              )
            )}

            {asking && (
              <div className="bg-white border border-slate-200 rounded-lg p-3 text-xs text-slate-600 flex items-center gap-2">
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-slate-900" />
                <span>
                  Reading Firestore data &amp; generating Tamil + English response...
                </span>
              </div>
            )}

            {errorMessage && (
              <div className="bg-rose-50 border border-rose-200 rounded-lg p-2.5 text-xs text-rose-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Quick Prompt Pills Row */}
          {messages.length > 0 && (
            <div className="px-3 py-1.5 bg-white border-t border-slate-100 flex items-center gap-1.5 overflow-x-auto shrink-0">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => void handleAskQuestion(q.question)}
                  disabled={asking}
                  className="px-2 py-1 text-[10.5px] font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded whitespace-nowrap cursor-pointer shrink-0"
                >
                  {q.label}
                </button>
              ))}
            </div>
          )}

          {/* Input Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAskQuestion(inputQuestion);
            }}
            className="p-3 bg-white border-t border-slate-200 flex items-center gap-2 shrink-0"
          >
            <input
              type="text"
              value={inputQuestion}
              onChange={(e) => setInputQuestion(e.target.value)}
              placeholder="Ask in English or தமிழ் (e.g. Sales, Stock, Reviews)..."
              disabled={asking}
              maxLength={1200}
              className="flex-1 text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900"
            />
            <button
              type="submit"
              disabled={asking || !inputQuestion.trim()}
              aria-label="Send question"
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}

      {/* Floating Bottom-Right Chat Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={isOpen ? 'Close Owner AI Chat' : 'Open Owner AI Chat'}
        className="hidden lg:inline-flex items-center gap-2.5 px-4 py-3 rounded-full bg-slate-900 hover:bg-slate-800 text-white shadow-lg border border-slate-700 transition-transform active:scale-95 cursor-pointer"
      >
        <div className="relative flex items-center justify-center">
          <MessageSquare className="w-4 h-4 text-emerald-400" />
          <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-emerald-400" />
        </div>
        <span className="text-xs font-semibold tracking-tight">
          {isOpen ? 'Close Data Chat' : 'Owner AI Chat (தமிழ் / EN)'}
        </span>
      </button>
    </div>
  );
}

export default OwnerDashboardChatWidget;
