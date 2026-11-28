import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  apiRequest,
  type ConsultantMessage,
  type ConsultantThread,
  type ExternalActionApproval,
  type WorkspaceData,
} from '../../lib/api';
import { StatusText } from '../StatusText';
import {
  ArrowRight,
  CheckCircle2,
  Languages,
  MessageSquarePlus,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

const FOCUS_AREAS = [
  'Business Performance',
  'Marketing Recommendations',
  'Menu & Pricing',
  'Growth Strategy',
  'Launch Planning',
  'Growth Goal Monitoring',
] as const;

const STARTER_PROMPTS = [
  {
    label: 'விற்பனை & உச்ச நேர ஆய்வு (Sales & Peak Hours)',
    focus: 'Business Performance',
    lang: 'bilingual' as const,
    prompt:
      'எங்கள் உணவகத்தின் விற்பனை, சராசரி ஆர்டர் மதிப்பு (AOV) மற்றும் உச்ச நேர (Peak Hour) செயல்பாட்டை ஆய்வு செய்து 3 முக்கிய நடவடிக்கைகளை பரிந்துரைக்கவும். Analyze our verified POS sales, AOV, and peak hours.',
  },
  {
    label: 'மெனு & விலை உத்தி (Menu & Pricing Mix)',
    focus: 'Menu & Pricing',
    lang: 'bilingual' as const,
    prompt:
      'பானகம் மெனுவில் அதிக லாபம் தரும் காம்போ மற்றும் விலை மாற்றங்களை தமிழ் மற்றும் ஆங்கிலத்தில் பரிந்துரைக்கவும்.',
  },
  {
    label: 'திறப்பு விழா தயார்நிலை (Launch Readiness)',
    focus: 'Launch Planning',
    lang: 'ta' as const,
    prompt:
      'எங்கள் உணவகத்தின் திறப்பு விழா (Soft Launch & Grand Opening) தயார்நிலை மற்றும் நிலுவையில் உள்ள முக்கிய பணிகளை பட்டியலிடுங்கள்.',
  },
  {
    label: 'Monthly & Quarterly Goal Recovery Plan',
    focus: 'Growth Goal Monitoring',
    lang: 'en' as const,
    prompt:
      'Review our monthly and quarterly Growth Goals, identify any targets that are at risk or off track, and recommend concrete corrective tasks.',
  },
];

export function GrowthConsultantView({
  workspace,
  userRole,
  onRefresh,
  onNavigate,
  initialFocusArea = 'Business Performance',
}: {
  workspace: WorkspaceData;
  userRole: 'owner' | 'manager' | 'operator';
  onRefresh: () => Promise<void>;
  onNavigate: (moduleId: string) => void;
  initialFocusArea?: string;
}) {
  const { restaurant } = workspace;
  const threads = workspace.consultantThreads || [];
  const allMessages = workspace.consultantMessages || [];
  const approvals = workspace.externalActionApprovals || [];
  const providerInfo = workspace.aiProviderInfo;

  const [selectedThreadId, setSelectedThreadId] = useState<number | null>(
    threads[0]?.id ?? null
  );
  const [language, setLanguage] = useState<'bilingual' | 'ta' | 'en'>('bilingual');
  const [focusArea, setFocusArea] = useState<string>(initialFocusArea);

  useEffect(() => {
    setFocusArea(initialFocusArea);
  }, [initialFocusArea]);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [convertingKey, setConvertingKey] = useState<string | null>(null);
  const [queuingKey, setQueuingKey] = useState<string | null>(null);
  const [decidingId, setDecidingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (selectedThreadId && threads.some((t) => t.id === selectedThreadId)) {
      return;
    }
    setSelectedThreadId(threads[0]?.id ?? null);
  }, [threads, selectedThreadId]);

  const activeMessages = useMemo(() => {
    if (!selectedThreadId) return [];
    return allMessages
      .filter((m) => Number(m.threadId) === Number(selectedThreadId))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [allMessages, selectedThreadId]);

  const pendingApprovalsCount = useMemo(
    () => approvals.filter((a) => a.status === 'pending_owner_approval').length,
    [approvals]
  );

  const handleNewThread = async () => {
    setError(null);
    try {
      const created = await apiRequest<ConsultantThread>(
        `/api/v1/restaurants/${restaurant.id}/consultant/threads`,
        {
          method: 'POST',
          body: JSON.stringify({
            title: `${focusArea} Consultation`,
            language,
            focusArea,
          }),
        }
      );
      await onRefresh();
      setSelectedThreadId(created.id);
    } catch (err: any) {
      setError(err?.message || 'Failed to start new consultation thread.');
    }
  };

  const handleDeleteThread = async (threadId: number) => {
    setError(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurant.id}/consultant/threads/${threadId}`,
        { method: 'DELETE' }
      );
      await onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete conversation thread.');
    }
  };

  const sendConsultationMessage = async (textToSend: string, overrideLang?: 'bilingual' | 'ta' | 'en', overrideFocus?: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed) return;
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        threadId: number;
        userMessage: ConsultantMessage;
        assistantMessage: ConsultantMessage;
      }>(`/api/v1/restaurants/${restaurant.id}/consultant/chat`, {
        method: 'POST',
        body: JSON.stringify({
          threadId: selectedThreadId,
          message: trimmed,
          language: overrideLang || language,
          focusArea: overrideFocus || focusArea,
        }),
      });
      setInputText('');
      await onRefresh();
      setSelectedThreadId(res.threadId);
    } catch (err: any) {
      setError(err?.message || 'Growth Consultant encountered an error.');
    } finally {
      setSending(false);
    }
  };

  const handleSubmitChat = async (e: FormEvent) => {
    e.preventDefault();
    await sendConsultationMessage(inputText);
  };

  const handleConvertTask = async (
    key: string,
    task: {
      title: string;
      phase: 'pre_launch' | 'soft_launch' | 'grand_opening' | 'post_launch';
      category: string;
      priority: 'high' | 'medium' | 'low';
      dueDaysFromNow: number;
    }
  ) => {
    setConvertingKey(key);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/consultant/convert-task`, {
        method: 'POST',
        body: JSON.stringify(task),
      });
      await onRefresh();
      setNotice(`Added "${task.title}" to Launch Planner tasks.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to convert recommendation to task.');
    } finally {
      setConvertingKey(null);
    }
  };

  const handleQueueExternalAction = async (
    key: string,
    ext: {
      actionType: string;
      targetSystem: string;
      summary: string;
      payloadPreview: string;
    }
  ) => {
    setQueuingKey(key);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/external-approvals`, {
        method: 'POST',
        body: JSON.stringify({
          ...ext,
          requestedByModule: 'growth_consultant',
        }),
      });
      await onRefresh();
      setNotice('Submitted external action to Owner Approval Queue. No external system was modified.');
    } catch (err: any) {
      setError(err?.message || 'Failed to queue external action for approval.');
    } finally {
      setQueuingKey(null);
    }
  };

  const handleDecideApproval = async (
    approvalId: number,
    decision: 'approved' | 'rejected'
  ) => {
    setDecidingId(approvalId);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurant.id}/external-approvals/${approvalId}/decide`,
        {
          method: 'POST',
          body: JSON.stringify({ decision }),
        }
      );
      await onRefresh();
      setNotice(
        decision === 'approved'
          ? 'Owner approval granted and logged in immutable audit trail.'
          : 'External action rejected and blocked by owner.'
      );
    } catch (err: any) {
      setError(err?.message || 'Failed to record owner approval decision.');
    } finally {
      setDecidingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">
            Growth Consultant (தமிழ் &amp; English)
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Provider-independent restaurant strategy advisor grounded in {restaurant.name}&apos;s verified POS, launch, and KPI telemetry.
          </p>
        </div>

        <div className="text-xs text-slate-500 font-mono">
          Adapter: {providerInfo?.provider || 'provider-independent'} · Model:{' '}
          {providerInfo?.model || 'configured'}
        </div>
      </div>

      {/* Analysis-Linked Decision Support Context Bar */}
      {(() => {
        const suite = workspace.intelligenceSuite;
        const latestRep = workspace.intelligenceReports?.[0];
        if (!suite) return null;
        return (
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900">
                  Linked Intelligence Snapshot ({suite.reportingPeriod})
                </span>
                <span className="font-mono px-2 py-0.5 border border-slate-300 bg-white rounded text-slate-800">
                  Data Health: {suite.dataHealth.overallStatus} ({suite.dataHealth.score}/100)
                </span>
                {latestRep && (
                  <span className="font-mono text-emerald-800">
                    Latest 10-Agent Report #{latestRep.id} linked
                  </span>
                )}
              </div>
              <p className="text-slate-600 font-mono tabular-nums">
                Net Sales ₹{Math.round(Number(suite.business.netSales || 0)).toLocaleString('en-IN')} · Food Cost{' '}
                {suite.financial.foodCostPct !== null ? `${suite.financial.foodCostPct}%` : suite.financial.cogsStatus} · Net Profit{' '}
                {suite.financial.netOperatingProfit !== null ? `₹${Math.round(Number(suite.financial.netOperatingProfit)).toLocaleString('en-IN')}` : suite.financial.netProfitStatus}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void sendConsultationMessage(
                    'Explain our top verified financial risks, FIFO food cost variance, and what single change we should execute tomorrow.',
                    language,
                    'Business Performance'
                  )
                }
                disabled={sending}
                className="px-3 py-1.5 font-medium bg-slate-900 hover:bg-slate-800 text-white rounded cursor-pointer"
              >
                Ask About Current Analysis
              </button>
              <button
                type="button"
                onClick={() => onNavigate('intelligence')}
                className="px-3 py-1.5 font-medium border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 rounded cursor-pointer"
              >
                Open Full 8-Module Analysis
              </button>
            </div>
          </div>
        );
      })()}

      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm rounded-lg flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('launch')}
            className="text-xs font-semibold text-emerald-900 underline cursor-pointer whitespace-nowrap"
          >
            View Tasks
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Conversation History Sidebar */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Conversation History
              </h2>
              <button
                type="button"
                onClick={handleNewThread}
                className="px-2.5 py-1 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded inline-flex items-center gap-1 cursor-pointer"
              >
                <MessageSquarePlus className="w-3.5 h-3.5" />
                <span>New</span>
              </button>
            </div>

            {threads.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">
                No saved threads yet. Ask a question in Tamil or English to begin.
              </p>
            ) : (
              <div className="space-y-1 max-h-96 overflow-y-auto">
                {threads.map((t) => {
                  const active = t.id === selectedThreadId;
                  return (
                    <div
                      key={t.id}
                      className={`group flex items-center justify-between px-2.5 py-2 rounded-md text-xs ${
                        active ? 'bg-slate-900 text-white' : 'hover:bg-slate-100 text-slate-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedThreadId(t.id)}
                        className="flex-1 text-left truncate cursor-pointer"
                      >
                        <div className="font-medium truncate">{t.title}</div>
                        <div
                          className={`text-[10px] mt-0.5 ${
                            active ? 'text-slate-300' : 'text-slate-400'
                          }`}
                        >
                          {t.focusArea} · {t.language.toUpperCase()}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteThread(t.id)}
                        className={`p-1 opacity-70 hover:opacity-100 cursor-pointer ${
                          active ? 'text-slate-300 hover:text-white' : 'text-slate-400 hover:text-red-700'
                        }`}
                        title="Delete thread"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 text-[11px] text-slate-500 space-y-1">
            <p className="font-medium text-slate-700">Safety &amp; Governance</p>
            <p>
              Recommendations never auto-execute external changes. External actions require explicit Owner Approval below.
            </p>
          </div>
        </div>

        {/* Active Consultation Workspace */}
        <div className="lg:col-span-3 bg-white border border-slate-200 rounded-lg flex flex-col min-h-[540px]">
          {/* Controls Bar */}
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500 inline-flex items-center gap-1">
                <Languages className="w-3.5 h-3.5" />
                <span>Language:</span>
              </span>
              {(
                [
                  { id: 'bilingual', label: 'தமிழ் + English' },
                  { id: 'ta', label: 'தமிழ் (Tamil)' },
                  { id: 'en', label: 'English' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLanguage(opt.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                    language === opt.id
                      ? 'bg-blue-700 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <label className="text-xs text-slate-500">Focus:</label>
              <select
                value={focusArea}
                onChange={(e) => setFocusArea(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-md"
              >
                {FOCUS_AREAS.map((area) => (
                  <option key={area} value={area}>
                    {area}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Messages Stream */}
          <div className="flex-1 p-5 space-y-4 overflow-y-auto max-h-[520px]">
            {activeMessages.length === 0 ? (
              <div className="space-y-4">
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600 space-y-1">
                  <p className="font-semibold text-slate-900">
                    வணக்கம்! Welcome to the Paanagam Intelligence Growth Consultant for {restaurant.name}.
                  </p>
                  <p>
                    Ask in Tamil or English about POS sales velocity, menu &amp; combo pricing, launch readiness, marketing ROI, or KPI goal recovery. Select a prompt below or type your own question:
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {STARTER_PROMPTS.map((sp) => (
                    <button
                      key={sp.label}
                      type="button"
                      disabled={sending}
                      onClick={() => {
                        setLanguage(sp.lang);
                        setFocusArea(sp.focus);
                        sendConsultationMessage(sp.prompt, sp.lang, sp.focus);
                      }}
                      className="p-3.5 text-left bg-white border border-slate-200 hover:border-slate-400 rounded-lg space-y-1 transition-colors cursor-pointer"
                    >
                      <p className="text-xs font-semibold text-slate-900">{sp.label}</p>
                      <p className="text-[11px] text-slate-500 line-clamp-2">{sp.prompt}</p>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              activeMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-lg p-4 space-y-3 ${
                    msg.role === 'user'
                      ? 'bg-slate-900 text-white ml-8'
                      : 'bg-slate-50 border border-slate-200 text-slate-900 mr-4'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] opacity-75">
                    <span className="font-medium">
                      {msg.role === 'user' ? 'Restaurant Owner' : 'Growth Consultant'}
                    </span>
                    <span className="font-mono">
                      {new Date(msg.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      {msg.providerName ? ` · ${msg.providerName}` : ''}
                    </span>
                  </div>

                  <div className="text-sm whitespace-pre-wrap leading-relaxed">{msg.content}</div>

                  {/* Actionable Tasks Extraction */}
                  {msg.role === 'assistant' &&
                    Array.isArray(msg.suggestedTasks) &&
                    msg.suggestedTasks.length > 0 && (
                      <div className="pt-3 border-t border-slate-200 space-y-2">
                        <p className="text-xs font-semibold text-slate-800">
                          Convert Recommendations into Actionable Tasks:
                        </p>
                        <div className="space-y-2">
                          {msg.suggestedTasks.map((st, idx) => {
                            const taskKey = `${msg.id}-task-${idx}`;
                            return (
                              <div
                                key={taskKey}
                                className="bg-white border border-slate-200 rounded-md p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                              >
                                <div>
                                  <span className="font-medium text-slate-900">{st.title}</span>
                                  <span className="text-slate-500 ml-2">
                                    ({st.category} · {st.priority} · due +{st.dueDaysFromNow}d)
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  disabled={convertingKey === taskKey}
                                  onClick={() => handleConvertTask(taskKey, st)}
                                  className="px-2.5 py-1 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded inline-flex items-center gap-1 cursor-pointer shrink-0"
                                >
                                  <span>
                                    {convertingKey === taskKey ? 'Adding...' : 'Add to Tasks'}
                                  </span>
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                  {/* Proposed External Actions Requiring Explicit Owner Approval */}
                  {msg.role === 'assistant' &&
                    Array.isArray(msg.proposedExternalActions) &&
                    msg.proposedExternalActions.length > 0 && (
                      <div className="pt-3 border-t border-slate-200 space-y-2">
                        <p className="text-xs font-semibold text-amber-900 flex items-center gap-1.5">
                          <ShieldAlert className="w-3.5 h-3.5 text-amber-700" />
                          <span>External Actions (Requires Explicit Owner Approval):</span>
                        </p>
                        {msg.proposedExternalActions.map((ext, idx) => {
                          const extKey = `${msg.id}-ext-${idx}`;
                          return (
                            <div
                              key={extKey}
                              className="bg-amber-50/70 border border-amber-200 rounded-md p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                              <div>
                                <div className="font-medium text-slate-900">
                                  {ext.targetSystem}: {ext.summary}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500 truncate max-w-lg">
                                  {ext.payloadPreview}
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={queuingKey === extKey}
                                onClick={() => handleQueueExternalAction(extKey, ext)}
                                className="px-2.5 py-1 text-xs font-medium bg-amber-800 hover:bg-amber-900 text-white rounded cursor-pointer shrink-0"
                              >
                                {queuingKey === extKey ? 'Queuing...' : 'Queue for Owner Approval'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                </div>
              ))
            )}
          </div>

          {/* Chat Composer */}
          <form
            onSubmit={handleSubmitChat}
            className="p-4 border-t border-slate-200 flex items-center gap-2"
          >
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              disabled={sending}
              placeholder="தமிழில் அல்லது ஆங்கிலத்தில் கேளுங்கள் — Ask about sales, menu pricing, launch tasks, or KPI goals..."
              className="flex-1 px-3.5 py-2.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
            <button
              type="submit"
              disabled={sending || !inputText.trim()}
              className="px-4 py-2.5 text-xs font-medium bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white rounded-md inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sending ? 'Consulting...' : 'Send'}</span>
            </button>
          </form>
        </div>
      </div>

      {/* Explicit Owner Approval Gate for External Actions */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-700" />
              <span>Owner Approval Queue for External Actions</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Zero external actions execute automatically. Every outbound campaign, pricing update, or channel dispatch requires explicit owner approval.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-600">
            {pendingApprovalsCount} Pending Approval
          </span>
        </div>

        {approvals.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No external action requests queued yet.
          </div>
        ) : (
          <ResponsiveTableContainer>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Requested</th>
                  <th className="py-2.5 px-4 font-medium">Target System &amp; Action Summary</th>
                  <th className="py-2.5 px-4 font-medium">Source Module</th>
                  <th className="py-2.5 px-4 font-medium">Governance Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Owner Decision</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {approvals.map((app: ExternalActionApproval) => (
                  <tr key={app.id}>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {new Date(app.createdAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">
                        {app.targetSystem} — {app.summary}
                      </div>
                      {app.executionNote && (
                        <div className="text-[11px] text-slate-500 mt-0.5">{app.executionNote}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600 capitalize whitespace-nowrap">
                      {app.requestedByModule.replace(/_/g, ' ')}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusText
                        status={
                          app.status === 'approved'
                            ? 'approved'
                            : app.status === 'rejected'
                              ? 'rejected'
                              : 'pending'
                        }
                        customLabel={app.status.replace(/_/g, ' ')}
                      />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {app.status === 'pending_owner_approval' && userRole === 'owner' ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={decidingId === app.id}
                            onClick={() => handleDecideApproval(app.id, 'approved')}
                            className="px-2.5 py-1 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 text-white rounded inline-flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            disabled={decidingId === app.id}
                            onClick={() => handleDecideApproval(app.id, 'rejected')}
                            className="px-2.5 py-1 text-xs font-medium border border-red-300 text-red-700 hover:bg-red-50 rounded inline-flex items-center gap-1 cursor-pointer"
                          >
                            <XCircle className="w-3 h-3" />
                            <span>Reject</span>
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] font-mono text-slate-400">
                          {app.decidedAt ? new Date(app.decidedAt).toLocaleDateString() : 'Owner only'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTableContainer>
        )}
      </div>
    </div>
  );
}
