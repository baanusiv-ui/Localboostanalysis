import React, { useEffect, useMemo, useState } from 'react';
import {
  apiRequest,
  SOCIAL_CAMPAIGN_TYPES,
  type CampaignItem,
  type ComplianceValidationReport,
  type InvitableMemberRole,
  type OrgMember,
  type SocialCampaignInsightDraft,
  type SocialCampaignPlannerResponse,
  type SocialCampaignTypeLabel,
  type WorkspaceData,
  type WorkspaceRole,
} from '../../lib/api';
import {
  INVITABLE_ROLE_OPTIONS,
  OwnerPermissionError,
  createOwnerGuardedAction,
  isOwnerRole,
  validateInviteMemberInput,
  type ValidatedInviteMemberPayload,
} from '../../lib/governance-permissions';
import { AiAdminPanel } from '../AiAdminPanel';
import { ComplianceValidatorPanel } from '../ComplianceValidatorPanel';
import { DeviceAndSyncAdminPanel } from '../DeviceAndSyncAdminPanel';
import {
  Bell,
  Calendar,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Lock,
  PauseCircle,
  PlayCircle,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

type CampaignStatusFilter = 'all' | 'active' | 'planned' | 'paused' | 'completed';

const CAMPAIGN_STATUS_STYLES: Record<string, string> = {
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  planned: 'bg-blue-50 text-blue-700 border-blue-200',
  paused: 'bg-amber-50 text-amber-800 border-amber-200',
  completed: 'bg-slate-100 text-slate-700 border-slate-200',
};

export function CampaignsPlannerView({
  workspace,
  userRole = 'owner',
  onRefresh,
  onNavigate,
  onDraftForCampaign,
  embedded = false,
}: {
  workspace: WorkspaceData;
  userRole?: 'owner' | 'manager' | 'operator';
  onRefresh: () => Promise<void>;
  onNavigate: (moduleId: string) => void;
  onDraftForCampaign?: (campaignId: number) => void;
  embedded?: boolean;
}) {
  const canManage = userRole === 'owner' || userRole === 'manager';
  const today = new Date().toISOString().slice(0, 10);

  const buildDefaultForm = () => ({
    title: '',
    objective: 'Increase evening family dine-in & takeaway orders',
    menuItem: workspace.menuItems[0]?.name || '',
    offerDetails: '',
    targetAudience: workspace.restaurant.targetCustomers || 'Local families & commuters',
    language: 'bilingual',
    tone: workspace.restaurant.brandVoice || 'Warm & Heritage',
    platform: 'Instagram',
    campaignDate: today,
    status: 'active' as 'active' | 'planned' | 'paused' | 'completed',
  });

  const [form, setForm] = useState(buildDefaultForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<CampaignStatusFilter>('all');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Social Insight-to-Campaign Planner & Feedback Loop State
  const [plannerTab, setPlannerTab] = useState<
    'planner' | 'suggestions' | 'create_from_insight' | 'scheduled' | 'published' | 'performance'
  >('planner');
  const [socialPlanner, setSocialPlanner] = useState<SocialCampaignPlannerResponse | null>(null);
  const [loadingSocialPlanner, setLoadingSocialPlanner] = useState(false);
  const [selectedDraftId, setSelectedDraftId] = useState<number | null>(null);
  const [draftEditor, setDraftEditor] = useState<SocialCampaignInsightDraft | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [creatingFromInsightId, setCreatingFromInsightId] = useState<number | null>(null);
  const [evalCampaignInsightId, setEvalCampaignInsightId] = useState<number | null>(null);
  const [evalSelectedPostIds, setEvalSelectedPostIds] = useState<number[]>([]);
  const [evaluatingPerf, setEvaluatingPerf] = useState(false);

  const loadSocialPlanner = async () => {
    setLoadingSocialPlanner(true);
    try {
      const res = await apiRequest<SocialCampaignPlannerResponse>(
        `/api/v1/restaurants/${workspace.restaurant.id}/social-intel/campaigns`
      );
      setSocialPlanner(res);
      if (res.campaignDrafts.length > 0 && selectedDraftId === null) {
        setSelectedDraftId(res.campaignDrafts[0].id);
        setDraftEditor(res.campaignDrafts[0]);
      }
      if (res.campaignDrafts.length > 0 && evalCampaignInsightId === null) {
        setEvalCampaignInsightId(res.campaignDrafts[0].id);
      }
    } catch {
      // Optional intelligence data
    } finally {
      setLoadingSocialPlanner(false);
    }
  };

  useEffect(() => {
    setForm(buildDefaultForm());
    setEditingId(null);
    setConfirmDeleteId(null);
    setFeedback(null);
    void loadSocialPlanner();
  }, [workspace.restaurant.id]);

  const handleSelectDraft = (draft: SocialCampaignInsightDraft) => {
    setSelectedDraftId(draft.id);
    setDraftEditor({ ...draft });
    setPlannerTab('create_from_insight');
  };

  const handleCreateDraftFromSuggestion = async (insightId: number) => {
    if (!canManage) return;
    setCreatingFromInsightId(insightId);
    setFeedback(null);
    try {
      const res = await apiRequest<{ campaignInsight: SocialCampaignInsightDraft }>(
        `/api/v1/restaurants/${workspace.restaurant.id}/social-intel/campaigns/from-insight`,
        {
          method: 'POST',
          body: JSON.stringify({ insightId }),
        }
      );
      await Promise.all([loadSocialPlanner(), onRefresh()]);
      setSelectedDraftId(res.campaignInsight.id);
      setDraftEditor(res.campaignInsight);
      setPlannerTab('create_from_insight');
      setFeedback({
        type: 'ok',
        text: `Generated editable Campaign Draft "${res.campaignInsight.title}" (status: draft — never auto-launched). Edit captions & schedule below.`,
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to generate campaign draft from insight.' });
    } finally {
      setCreatingFromInsightId(null);
    }
  };

  const handleSaveInsightDraft = async (nextStatus?: SocialCampaignInsightDraft['approvalStatus']) => {
    if (!canManage || !draftEditor) return;
    setSavingDraft(true);
    setFeedback(null);
    try {
      const payload = {
        ...draftEditor,
        approvalStatus: nextStatus || draftEditor.approvalStatus,
      };
      const res = await apiRequest<{ campaignInsight: SocialCampaignInsightDraft }>(
        `/api/v1/restaurants/${workspace.restaurant.id}/social-intel/campaigns/${draftEditor.id}`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        }
      );
      setDraftEditor(res.campaignInsight);
      await Promise.all([loadSocialPlanner(), onRefresh()]);
      setFeedback({
        type: 'ok',
        text: `Saved campaign draft "${res.campaignInsight.title}" (${res.campaignInsight.approvalStatus}).`,
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to save campaign draft.' });
    } finally {
      setSavingDraft(false);
    }
  };

  const handleEvaluateCampaignFeedbackLoop = async () => {
    if (!canManage || !evalCampaignInsightId) return;
    setEvaluatingPerf(true);
    setFeedback(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${workspace.restaurant.id}/social-intel/campaigns/${evalCampaignInsightId}/evaluate`,
        {
          method: 'POST',
          body: JSON.stringify({ socialPostIds: evalSelectedPostIds }),
        }
      );
      await loadSocialPlanner();
      setFeedback({
        type: 'ok',
        text: 'Evaluated actual post metrics & post-campaign comment sentiment against KPI targets and fed learnings back into Social Growth Intelligence.',
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to evaluate campaign performance.' });
    } finally {
      setEvaluatingPerf(false);
    }
  };

  const handleDateChange = (nextDate: string) => {
    setForm((prev) => ({
      ...prev,
      campaignDate: nextDate,
      status:
        editingId === null
          ? nextDate > today
            ? 'planned'
            : 'active'
          : prev.status,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !form.title.trim() || !form.objective.trim()) return;
    setSaving(true);
    setFeedback(null);
    try {
      if (editingId !== null) {
        await apiRequest(`/api/v1/restaurants/${workspace.restaurant.id}/campaigns/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
        setEditingId(null);
        setForm(buildDefaultForm());
        await onRefresh();
        setFeedback({ type: 'ok', text: `Updated campaign "${form.title.trim()}".` });
      } else {
        await apiRequest(`/api/v1/restaurants/${workspace.restaurant.id}/campaigns`, {
          method: 'POST',
          body: JSON.stringify(form),
        });
        setForm(buildDefaultForm());
        await onRefresh();
        setFeedback({ type: 'ok', text: `Created campaign "${form.title.trim()}".` });
      }
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to save campaign.' });
    } finally {
      setSaving(false);
    }
  };

  const handleStartEdit = (camp: CampaignItem) => {
    if (!canManage) return;
    setEditingId(camp.id);
    setConfirmDeleteId(null);
    setFeedback(null);
    setForm({
      title: camp.title || '',
      objective: camp.objective || '',
      menuItem: camp.menuItem || '',
      offerDetails: camp.offerDetails || '',
      targetAudience: camp.targetAudience || workspace.restaurant.targetCustomers || 'Local families & commuters',
      language: camp.language || 'bilingual',
      tone: camp.tone || workspace.restaurant.brandVoice || 'Warm & Heritage',
      platform: camp.platform || 'Instagram',
      campaignDate: camp.campaignDate || today,
      status: (['planned', 'active', 'paused', 'completed'].includes(camp.status)
        ? camp.status
        : 'active') as 'active' | 'planned' | 'paused' | 'completed',
    });
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setForm(buildDefaultForm());
  };

  const handleStatusChange = async (
    camp: CampaignItem,
    nextStatus: 'active' | 'planned' | 'paused' | 'completed'
  ) => {
    if (!canManage) return;
    setBusyId(camp.id);
    setFeedback(null);
    try {
      await apiRequest(`/api/v1/restaurants/${workspace.restaurant.id}/campaigns/${camp.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: nextStatus }),
      });
      await onRefresh();
      setFeedback({ type: 'ok', text: `"${camp.title}" marked as ${nextStatus}.` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to update campaign status.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (camp: CampaignItem) => {
    if (!canManage) return;
    setBusyId(camp.id);
    setFeedback(null);
    try {
      await apiRequest(`/api/v1/restaurants/${workspace.restaurant.id}/campaigns/${camp.id}`, {
        method: 'DELETE',
      });
      setConfirmDeleteId(null);
      if (editingId === camp.id) {
        handleCancelEdit();
      }
      await onRefresh();
      setFeedback({ type: 'ok', text: `Deleted campaign "${camp.title}" and detached any linked drafts.` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to delete campaign.' });
    } finally {
      setBusyId(null);
    }
  };

  const statusCounts = {
    all: workspace.campaigns.length,
    active: workspace.campaigns.filter((c) => c.status === 'active').length,
    planned: workspace.campaigns.filter((c) => c.status === 'planned').length,
    paused: workspace.campaigns.filter((c) => c.status === 'paused').length,
    completed: workspace.campaigns.filter((c) => c.status === 'completed').length,
  };

  const filteredCampaigns = workspace.campaigns.filter((c) =>
    statusFilter === 'all' ? true : c.status === statusFilter
  );

  return (
    <div className="space-y-6">
      {!embedded && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold text-slate-900">
              Marketing Campaigns
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Plan seasonal, festival, and menu spotlight campaigns linked directly to Content Studio drafts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('studio')}
            className="px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer whitespace-nowrap"
          >
            Open Content Studio
          </button>
        </div>
      )}

      {!canManage && (
        <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-800">
          Read-only view: Operator accounts can browse campaigns and launch drafts in Content Studio, while owners and managers create, edit, pause, or delete campaigns.
        </div>
      )}

      {feedback && (
        <div
          className={`p-3 rounded-md border text-xs ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Total Campaigns</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {statusCounts.all}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Active</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-emerald-700 mt-1">
            {statusCounts.active}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Planned</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-blue-700 mt-1">
            {statusCounts.planned}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Linked Content Posts</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {workspace.contentItems.filter((c) => c.campaignId !== null).length}
          </p>
        </div>
      </div>

      {/* Campaign Planner Workflow Tabs (Section 9) */}
      <div className="border-b border-slate-200 flex items-center gap-5 overflow-x-auto">
        {(
          [
            { id: 'planner', label: `All Campaigns (${statusCounts.all})` },
            {
              id: 'suggestions',
              label: `Campaign Suggestions (${socialPlanner?.campaignSuggestions.length ?? 0})`,
            },
            {
              id: 'create_from_insight',
              label: `Create from Insight (${socialPlanner?.campaignDrafts.length ?? 0})`,
            },
            { id: 'scheduled', label: `Scheduled (${statusCounts.planned})` },
            { id: 'published', label: `Published (${statusCounts.active + statusCounts.completed})` },
            {
              id: 'performance',
              label: `Campaign Performance (${socialPlanner?.campaignPerformance.length ?? 0})`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setPlannerTab(tab.id)}
            className={`pb-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              plannerTab === tab.id
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {plannerTab === 'suggestions' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Social Growth Intelligence — Campaign Suggestions
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Convert measured post performance &amp; customer sentiment insights into editable Tamil-first campaign drafts. Never auto-launched.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('social_intelligence')}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap"
            >
              Open Social Intelligence
            </button>
          </div>
          {loadingSocialPlanner && !socialPlanner ? (
            <p className="text-xs text-slate-500 text-center py-6">Loading campaign suggestions...</p>
          ) : (socialPlanner?.campaignSuggestions || []).length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
              No open campaign suggestions right now. Run Social Growth Intelligence to generate new data-backed suggestions.
            </div>
          ) : (
            (socialPlanner?.campaignSuggestions || []).map((ins) => (
              <div key={ins.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <span className="font-mono font-semibold text-slate-500">
                      {ins.priority} · {ins.relatedCampaignSuggestion.campaignType} · {ins.relatedCampaignSuggestion.platform}
                    </span>
                    <h3 className="text-sm font-semibold text-slate-900 mt-0.5">{ins.title}</h3>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      disabled={creatingFromInsightId === ins.id}
                      onClick={() => void handleCreateDraftFromSuggestion(ins.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>
                        {creatingFromInsightId === ins.id ? 'Generating Draft...' : 'Create Campaign from Insight'}
                      </span>
                    </button>
                  )}
                </div>
                <p className="text-slate-600">{ins.reason}</p>
                <p className="text-slate-700">
                  <strong>Recommended Action:</strong> {ins.recommendedAction}
                </p>
              </div>
            ))
          )}
        </div>
      )}

      {plannerTab === 'create_from_insight' && (
        <div className="space-y-4">
          {(socialPlanner?.campaignDrafts || []).length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500 space-y-2">
              <p>No insight-generated campaign drafts yet.</p>
              <p>
                Open the <strong>Campaign Suggestions</strong> tab or <strong>Social Growth Intelligence</strong> and click &ldquo;Create Campaign from Insight&rdquo;.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="p-3.5 border-b border-slate-200 text-xs font-semibold text-slate-900">
                  Editable Insight Drafts ({socialPlanner?.campaignDrafts.length ?? 0})
                </div>
                <div className="divide-y divide-slate-100">
                  {(socialPlanner?.campaignDrafts || []).map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => handleSelectDraft(d)}
                      className={`w-full text-left p-3.5 space-y-1 cursor-pointer ${
                        draftEditor?.id === d.id ? 'bg-slate-900 text-white' : 'hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <p className="text-xs font-semibold truncate">{d.title}</p>
                      <p className={`text-[11px] truncate ${draftEditor?.id === d.id ? 'text-slate-300' : 'text-slate-500'}`}>
                        {d.campaignType} · {d.platform}
                      </p>
                      <span className="text-[10px] font-mono uppercase">{d.approvalStatus}</span>
                    </button>
                  ))}
                </div>
              </div>

              {draftEditor && (
                <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-5 space-y-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Editable Campaign Draft (Owner Review Required)
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Status: <strong className="uppercase">{draftEditor.approvalStatus}</strong> · Never auto-published or auto-launched
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">Campaign Type</label>
                      <select
                        value={draftEditor.campaignType}
                        onChange={(e) =>
                          setDraftEditor({ ...draftEditor, campaignType: e.target.value as SocialCampaignTypeLabel })
                        }
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                      >
                        {SOCIAL_CAMPAIGN_TYPES.map((ct) => (
                          <option key={ct} value={ct}>
                            {ct}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">Title</label>
                      <input
                        type="text"
                        value={draftEditor.title}
                        onChange={(e) => setDraftEditor({ ...draftEditor, title: e.target.value })}
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">Product / Service</label>
                      <input
                        type="text"
                        value={draftEditor.productOrService}
                        onChange={(e) => setDraftEditor({ ...draftEditor, productOrService: e.target.value })}
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">Target Audience</label>
                      <input
                        type="text"
                        value={draftEditor.targetAudience}
                        onChange={(e) => setDraftEditor({ ...draftEditor, targetAudience: e.target.value })}
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">Platform</label>
                      <input
                        type="text"
                        value={draftEditor.platform}
                        onChange={(e) => setDraftEditor({ ...draftEditor, platform: e.target.value })}
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">Content Format</label>
                        <input
                          type="text"
                          value={draftEditor.contentFormat}
                          onChange={(e) => setDraftEditor({ ...draftEditor, contentFormat: e.target.value })}
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">Duration (Days)</label>
                        <input
                          type="number"
                          min={1}
                          value={draftEditor.durationDays}
                          onChange={(e) => setDraftEditor({ ...draftEditor, durationDays: Number(e.target.value) || 7 })}
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">Objective</label>
                    <input
                      type="text"
                      value={draftEditor.objective}
                      onChange={(e) => setDraftEditor({ ...draftEditor, objective: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Tamil-First Caption (தமிழ்)
                      </label>
                      <textarea
                        rows={4}
                        value={draftEditor.tamilFirstCaption}
                        onChange={(e) => setDraftEditor({ ...draftEditor, tamilFirstCaption: e.target.value })}
                        className="w-full p-2.5 text-xs border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        English Caption
                      </label>
                      <textarea
                        rows={4}
                        value={draftEditor.englishCaption}
                        onChange={(e) => setDraftEditor({ ...draftEditor, englishCaption: e.target.value })}
                        className="w-full p-2.5 text-xs border border-slate-300 rounded-md"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">Image / Creative Brief</label>
                      <textarea
                        rows={2}
                        value={draftEditor.imageBrief}
                        onChange={(e) => setDraftEditor({ ...draftEditor, imageBrief: e.target.value })}
                        className="w-full p-2.5 text-xs border border-slate-300 rounded-md"
                      />
                    </div>
                    <div className="space-y-2">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">Call to Action (CTA)</label>
                        <input
                          type="text"
                          value={draftEditor.cta}
                          onChange={(e) => setDraftEditor({ ...draftEditor, cta: e.target.value })}
                          className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">Budget Suggestion</label>
                        <input
                          type="text"
                          value={draftEditor.budgetSuggestion}
                          onChange={(e) => setDraftEditor({ ...draftEditor, budgetSuggestion: e.target.value })}
                          className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-slate-50 rounded-md p-3.5">
                    <div>
                      <p className="text-[11px] font-semibold text-slate-700">Recommended IST Schedule</p>
                      <p className="text-slate-600 mt-1">
                        Days: {(draftEditor.recommendedSchedule.bestDays || []).join(', ') || 'Based on historical IST data'}
                      </p>
                      <p className="text-slate-600">
                        Time: <span className="font-mono">{draftEditor.recommendedSchedule.bestTimeIst}</span> · {draftEditor.recommendedSchedule.postingCadence}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold text-slate-700">KPI Targets</p>
                      <p className="font-mono text-slate-700 mt-1">
                        Reach: {draftEditor.kpiTargets.targetReach ?? 'N/A'} · ER: {draftEditor.kpiTargets.targetEngagementRatePct ?? 'N/A'}%
                      </p>
                      <p className="font-mono text-slate-700">
                        Comments: {draftEditor.kpiTargets.targetComments ?? 'N/A'} · Positive Sentiment: {draftEditor.kpiTargets.targetPositiveSentimentPct ?? 'N/A'}%
                      </p>
                    </div>
                  </div>

                  {canManage && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        disabled={savingDraft}
                        onClick={() => void handleSaveInsightDraft('draft')}
                        className="px-3.5 py-2 font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                      >
                        {savingDraft ? 'Saving...' : 'Save Editable Draft'}
                      </button>
                      <button
                        type="button"
                        disabled={savingDraft}
                        onClick={() => void handleSaveInsightDraft('scheduled')}
                        className="px-3.5 py-2 font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
                      >
                        Approve &amp; Mark Scheduled
                      </button>
                      {draftEditor.campaignId && onDraftForCampaign && (
                        <button
                          type="button"
                          onClick={() => onDraftForCampaign(draftEditor.campaignId!)}
                          className="px-3.5 py-2 font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-md cursor-pointer"
                        >
                          Open in Content Studio
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {plannerTab === 'performance' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 text-xs">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Post-Campaign Feedback Loop — Evaluate &amp; Feed Back to Growth Intelligence
              </h2>
              <p className="text-slate-500 mt-0.5">
                Link published social posts to a campaign draft to compare actual reach, engagement rate, and comment sentiment against KPI targets and write learnings back into Growth Intelligence.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Select Campaign Draft</label>
                <select
                  value={evalCampaignInsightId || ''}
                  onChange={(e) => setEvalCampaignInsightId(Number(e.target.value) || null)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="">Choose a campaign draft...</option>
                  {(socialPlanner?.campaignDrafts || []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title} ({d.campaignType} · {d.approvalStatus})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Link Published Social Posts (Optional override)
                </label>
                <div className="max-h-28 overflow-y-auto border border-slate-200 rounded-md p-2 space-y-1">
                  {(socialPlanner?.availablePosts || []).length === 0 ? (
                    <p className="text-slate-400">No synchronized social posts available yet.</p>
                  ) : (
                    (socialPlanner?.availablePosts || []).map((p) => {
                      const checked = evalSelectedPostIds.includes(p.id);
                      return (
                        <label key={p.id} className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setEvalSelectedPostIds((prev) =>
                                e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id)
                              )
                            }
                          />
                          <span className="truncate">
                            [{p.platform}] {p.postType} — {p.caption || `Post #${p.id}`}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            {canManage && (
              <button
                type="button"
                disabled={!evalCampaignInsightId || evaluatingPerf}
                onClick={() => void handleEvaluateCampaignFeedbackLoop()}
                className="inline-flex items-center gap-1.5 px-4 py-2 font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {evaluatingPerf
                    ? 'Evaluating & Updating Growth Intelligence...'
                    : 'Evaluate & Feed Back to Growth Intelligence'}
                </span>
              </button>
            )}
          </div>

          {(socialPlanner?.campaignPerformance || []).length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
              No post-campaign performance evaluations logged yet.
            </div>
          ) : (
            (socialPlanner?.campaignPerformance || []).map((perf) => (
              <div key={perf.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    Evaluation #{perf.id} · Outcome:{' '}
                    <span className="uppercase font-mono text-blue-700">
                      {perf.kpiComparison.overallStatus.replace(/_/g, ' ')}
                    </span>
                  </span>
                  {perf.fedBackToGrowth && (
                    <span className="text-emerald-700 font-medium">
                      ✓ Fed back into Social Growth Intelligence
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 rounded-md p-3 font-mono tabular-nums">
                  <div>
                    <span className="block text-[10px] font-sans text-slate-500">Actual Reach</span>
                    <strong>{perf.actualMetrics.totalReach ?? 'N/A'}</strong>
                  </div>
                  <div>
                    <span className="block text-[10px] font-sans text-slate-500">Actual Engagement</span>
                    <strong>{perf.actualMetrics.totalEngagement ?? 'N/A'}</strong>
                  </div>
                  <div>
                    <span className="block text-[10px] font-sans text-slate-500">Avg Eng. Rate</span>
                    <strong>
                      {perf.actualMetrics.avgEngagementRatePct !== null
                        ? `${perf.actualMetrics.avgEngagementRatePct}%`
                        : 'N/A'}
                    </strong>
                  </div>
                  <div>
                    <span className="block text-[10px] font-sans text-slate-500">Positive Sentiment</span>
                    <strong>
                      {perf.commentSentimentSummary.positivePct !== null
                        ? `${perf.commentSentimentSummary.positivePct}%`
                        : 'N/A'}
                    </strong>
                  </div>
                </div>
                <p className="text-slate-700">{perf.learningSummary}</p>
              </div>
            ))
          )}
        </div>
      )}

      {(plannerTab === 'planner' || plannerTab === 'scheduled' || plannerTab === 'published') && (
        <>
          {plannerTab === 'planner' && canManage && (
        <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-slate-500" />
              <span>{editingId !== null ? 'Edit Campaign' : 'Create Campaign'}</span>
            </h2>
            {editingId !== null && (
              <button
                type="button"
                onClick={handleCancelEdit}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel Edit</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Campaign Title *
              </label>
              <input
                type="text"
                required
                placeholder="e.g., Weekend Paanagam Spotlight"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Objective *
              </label>
              <input
                type="text"
                required
                placeholder="Business goal for this campaign"
                value={form.objective}
                onChange={(e) => setForm({ ...form, objective: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Primary Channel
              </label>
              <select
                value={form.platform}
                onChange={(e) => setForm({ ...form, platform: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="Instagram">Instagram</option>
                <option value="Google Business">Google Business</option>
                <option value="Facebook">Facebook</option>
                <option value="WhatsApp">WhatsApp</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Target Date
              </label>
              <input
                type="date"
                value={form.campaignDate}
                onChange={(e) => handleDateChange(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Featured Menu Item
              </label>
              <input
                type="text"
                list="campaign-menu-options"
                placeholder="Select or type signature dish"
                value={form.menuItem}
                onChange={(e) => setForm({ ...form, menuItem: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
              <datalist id="campaign-menu-options">
                {workspace.menuItems.map((m) => (
                  <option key={m.id} value={m.name}>
                    {m.name} {m.price ? `(${m.price})` : ''}
                  </option>
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Language
              </label>
              <select
                value={form.language}
                onChange={(e) => setForm({ ...form, language: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="bilingual">Bilingual (Tamil + English)</option>
                <option value="ta">Tamil (தமிழ்)</option>
                <option value="en">English</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Tone &amp; Voice
              </label>
              <input
                type="text"
                placeholder="e.g., Warm & Heritage"
                value={form.tone}
                onChange={(e) => setForm({ ...form, tone: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Status
              </label>
              <select
                value={form.status}
                onChange={(e) =>
                  setForm({
                    ...form,
                    status: e.target.value as 'active' | 'planned' | 'paused' | 'completed',
                  })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="active">Active</option>
                <option value="planned">Planned</option>
                {editingId !== null && <option value="paused">Paused</option>}
                {editingId !== null && <option value="completed">Completed</option>}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Target Audience
              </label>
              <input
                type="text"
                placeholder="e.g., Local families & evening commuters"
                value={form.targetAudience}
                onChange={(e) => setForm({ ...form, targetAudience: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Verified Offer Details (Optional)
              </label>
              <input
                type="text"
                placeholder="Only factual store offers, e.g., Combo with dry ginger murukku ₹110"
                value={form.offerDetails}
                onChange={(e) => setForm({ ...form, offerDetails: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-md cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {saving
                  ? 'Saving...'
                  : editingId !== null
                    ? 'Save Campaign Changes'
                    : 'Create Campaign'}
              </span>
            </button>
          </div>
        </form>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {(['all', 'active', 'planned', 'paused', 'completed'] as CampaignStatusFilter[]).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border capitalize cursor-pointer ${
              statusFilter === st
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {st} ({statusCounts[st]})
          </button>
        ))}
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <ResponsiveTableContainer>
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">Campaign &amp; Spotlight</th>
                <th className="py-2.5 px-4">Channel &amp; Audience</th>
                <th className="py-2.5 px-4">Target Date</th>
                <th className="py-2.5 px-4">Linked Posts</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredCampaigns
                .filter((c) =>
                  plannerTab === 'scheduled'
                    ? c.status === 'planned'
                    : plannerTab === 'published'
                      ? c.status === 'active' || c.status === 'completed'
                      : true
                )
                .length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    {workspace.campaigns.length === 0
                      ? 'No campaigns created yet.'
                      : `No matching campaigns found in this view.`}
                  </td>
                </tr>
              ) : (
                filteredCampaigns
                  .filter((c) =>
                    plannerTab === 'scheduled'
                      ? c.status === 'planned'
                      : plannerTab === 'published'
                        ? c.status === 'active' || c.status === 'completed'
                        : true
                  )
                  .map((camp) => {
                  const linked = workspace.contentItems.filter(
                    (c) => c.campaignId === camp.id
                  );
                  const publishedCount = linked.filter((c) => c.approvalStatus === 'published').length;
                  const approvedCount = linked.filter((c) => c.approvalStatus === 'approved').length;
                  const pendingCount = linked.filter(
                    (c) =>
                      c.approvalStatus === 'pending_approval' ||
                      c.approvalStatus === 'ready_for_review'
                  ).length;
                  const draftCount = linked.filter(
                    (c) => c.approvalStatus === 'draft' || c.approvalStatus === 'rejected'
                  ).length;

                  const isBusy = busyId === camp.id;
                  const badgeStyle =
                    CAMPAIGN_STATUS_STYLES[camp.status] || CAMPAIGN_STATUS_STYLES.planned;

                  return (
                    <tr key={camp.id} className="hover:bg-slate-50/70 align-top">
                      <td className="py-3 px-4 space-y-1">
                        <p className="font-semibold text-slate-900">{camp.title}</p>
                        <p className="text-slate-600">{camp.objective}</p>
                        {(camp.menuItem || camp.offerDetails) && (
                          <p className="text-[11px] text-slate-500">
                            {camp.menuItem ? `Menu: ${camp.menuItem}` : ''}
                            {camp.menuItem && camp.offerDetails ? ' · ' : ''}
                            {camp.offerDetails ? `Offer: ${camp.offerDetails}` : ''}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-600 space-y-1">
                        <p className="font-medium text-slate-800">
                          {camp.platform} · {camp.language}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {camp.targetAudience || 'Local families'}
                        </p>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {camp.campaignDate}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-mono tabular-nums font-semibold text-slate-900">
                          {linked.length} post{linked.length === 1 ? '' : 's'}
                        </p>
                        {linked.length > 0 && (
                          <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                            {publishedCount} pub · {approvedCount} app · {pendingCount} rev · {draftCount} draft
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-block px-2 py-0.5 text-[11px] font-medium capitalize rounded border ${badgeStyle}`}
                        >
                          {camp.status}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onDraftForCampaign
                                ? onDraftForCampaign(camp.id)
                                : onNavigate('studio')
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded cursor-pointer whitespace-nowrap"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>Draft Post</span>
                          </button>

                          {canManage && (
                            <>
                              {camp.status !== 'active' && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleStatusChange(camp, 'active')}
                                  title="Activate campaign"
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded cursor-pointer disabled:opacity-50"
                                >
                                  <PlayCircle className="w-3 h-3" />
                                  <span>Activate</span>
                                </button>
                              )}
                              {camp.status === 'active' && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleStatusChange(camp, 'paused')}
                                  title="Pause campaign"
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded cursor-pointer disabled:opacity-50"
                                >
                                  <PauseCircle className="w-3 h-3" />
                                  <span>Pause</span>
                                </button>
                              )}
                              {camp.status !== 'completed' && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleStatusChange(camp, 'completed')}
                                  title="Mark completed"
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded cursor-pointer disabled:opacity-50"
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>Complete</span>
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleStartEdit(camp)}
                                title="Edit campaign"
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded cursor-pointer disabled:opacity-50"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>Edit</span>
                              </button>

                              {confirmDeleteId === camp.id ? (
                                <span className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleDelete(camp)}
                                    className="px-2 py-1 text-[11px] font-medium text-white bg-red-600 hover:bg-red-700 rounded cursor-pointer disabled:opacity-50"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setConfirmDeleteId(camp.id)}
                                  title="Delete campaign"
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-red-700 bg-white hover:bg-red-50 border border-red-200 rounded cursor-pointer disabled:opacity-50"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Delete</span>
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </ResponsiveTableContainer>
      </div>
        </>
      )}
    </div>
  );
}

export function ApprovalsAndPublishingView({
  workspace,
  userRole,
  onRefresh,
  onNavigate,
}: {
  workspace: WorkspaceData;
  userRole: 'owner' | 'manager' | 'operator';
  onRefresh: () => Promise<void>;
  onNavigate: (moduleId: string) => void;
}) {
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [rejectReasons, setRejectReasons] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [validatingId, setValidatingId] = useState<number | null>(null);
  const [liveReports, setLiveReports] = useState<Record<number, ComplianceValidationReport>>({});
  const [interceptedById, setInterceptedById] = useState<
    Record<number, { action: 'submit' | 'approve'; message: string }>
  >({});
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const canApprove = userRole === 'owner' || userRole === 'manager';

  const getItemReport = (item: WorkspaceData['contentItems'][number]) =>
    liveReports[item.id] ?? item.complianceReport ?? null;

  const complianceSummary = useMemo(() => {
    let passed = 0;
    let warnings = 0;
    let blocked = 0;
    for (const item of workspace.contentItems) {
      const report = liveReports[item.id] ?? item.complianceReport;
      if (!report) continue;
      if (report.status === 'blocked') blocked += 1;
      else if (report.status === 'warnings') warnings += 1;
      else passed += 1;
    }
    return {
      total: workspace.contentItems.length,
      passed,
      warnings,
      blocked,
    };
  }, [workspace.contentItems, liveReports]);

  const items = workspace.contentItems.filter((item) => {
    if (statusFilter === 'all') return true;
    if (statusFilter === 'compliance_issues') {
      const report = getItemReport(item);
      return Boolean(report && (report.status === 'blocked' || report.status === 'warnings'));
    }
    if (statusFilter === 'pending') {
      return (
        item.approvalStatus === 'pending_approval' ||
        item.approvalStatus === 'ready_for_review' ||
        item.approvalStatus === 'draft'
      );
    }
    return item.approvalStatus === statusFilter;
  });

  const handleRevalidateCompliance = async (contentItemId: number) => {
    setValidatingId(contentItemId);
    setFeedback(null);
    try {
      const res = await apiRequest<{ report: ComplianceValidationReport }>(
        '/api/v1/compliance/validate',
        {
          method: 'POST',
          body: JSON.stringify({
            restaurantId: workspace.restaurant.id,
            contentItemId,
          }),
        }
      );
      if (res?.report) {
        setLiveReports((prev) => ({ ...prev, [contentItemId]: res.report }));
        if (res.report.status !== 'blocked') {
          setInterceptedById((prev) => {
            const next = { ...prev };
            delete next[contentItemId];
            return next;
          });
        }
        setFeedback({
          type: res.report.status === 'blocked' ? 'err' : 'ok',
          text: `Compliance Validator re-checked item #${contentItemId}: ${res.report.summary}`,
        });
      }
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Compliance validation failed.' });
    } finally {
      setValidatingId(null);
    }
  };

  const handleTransition = async (
    contentItemId: number,
    action: 'submit' | 'approve' | 'reject' | 'cancel',
    overrideComplianceBlock = false
  ) => {
    setBusyId(contentItemId);
    setFeedback(null);
    try {
      const res = await apiRequest<{ complianceReport?: ComplianceValidationReport }>(
        `/api/v1/approvals/${contentItemId}/transition`,
        {
          method: 'POST',
          body: JSON.stringify({
            restaurantId: workspace.restaurant.id,
            action,
            reason: rejectReasons[contentItemId] || '',
            ...(overrideComplianceBlock ? { overrideComplianceBlock: true } : {}),
          }),
        }
      );
      if (res?.complianceReport) {
        setLiveReports((prev) => ({ ...prev, [contentItemId]: res.complianceReport! }));
      }
      setInterceptedById((prev) => {
        const next = { ...prev };
        delete next[contentItemId];
        return next;
      });
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: overrideComplianceBlock
          ? `Content item #${contentItemId} updated (${action}) with explicit owner compliance override.`
          : `Content item #${contentItemId} updated (${action}).`,
      });
    } catch (err: any) {
      if (
        (err?.code === 'COMPLIANCE_VALIDATION_FAILED' || err?.status === 422) &&
        err?.data?.complianceReport
      ) {
        const interceptedReport = err.data.complianceReport as ComplianceValidationReport;
        setLiveReports((prev) => ({ ...prev, [contentItemId]: interceptedReport }));
        if (action === 'submit' || action === 'approve') {
          setInterceptedById((prev) => ({
            ...prev,
            [contentItemId]: {
              action,
              message: err?.message || interceptedReport.summary,
            },
          }));
        }
        setFeedback({
          type: 'err',
          text: `Compliance Validator intercepted item #${contentItemId}: ${
            err?.message || interceptedReport.summary
          }`,
        });
      } else {
        setFeedback({ type: 'err', text: err?.message || 'Transition failed.' });
      }
    } finally {
      setBusyId(null);
    }
  };

  const handlePublish = async (contentItemId: number, version: number) => {
    setBusyId(contentItemId);
    setFeedback(null);
    try {
      const res = await apiRequest<{ idempotentReplay?: boolean; message?: string }>(
        `/api/v1/publishing/${contentItemId}/publish`,
        {
          method: 'POST',
          body: JSON.stringify({
            restaurantId: workspace.restaurant.id,
            idempotencyKey: `pub-${contentItemId}-v${version}`,
          }),
        }
      );
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: res.message || `Published content item #${contentItemId} (v${version}) to connected account.`,
      });
    } catch (err: any) {
      await onRefresh().catch(() => {});
      setFeedback({ type: 'err', text: err?.message || 'Publishing failed.' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">
            Owner Approvals &amp; Publishing Queue
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Compliance Validator automatically checks every post against Facebook, Instagram, and Google API constraints before it enters owner approval.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {[
            { id: 'all', label: 'All' },
            {
              id: 'compliance_issues',
              label:
                complianceSummary.blocked + complianceSummary.warnings > 0
                  ? `Compliance Issues (${complianceSummary.blocked + complianceSummary.warnings})`
                  : 'Compliance Issues',
            },
            { id: 'pending', label: 'Needs Review' },
            { id: 'approved', label: 'Approved' },
            { id: 'published', label: 'Published' },
            { id: 'failed', label: 'Failed' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Compliance Validator Gate Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-slate-800">
          <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0" />
          <span className="font-semibold text-slate-900">Pre-Approval Compliance Validator</span>
          <span className="text-slate-400">·</span>
          <span className="text-slate-600">Facebook · Instagram · Google Business Profile</span>
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-[11px]">
          <span className="text-slate-600">Checked: {complianceSummary.total}</span>
          <span className="text-slate-300">·</span>
          <span className="text-emerald-700 font-medium">Passed: {complianceSummary.passed}</span>
          <span className="text-slate-300">·</span>
          <span className="text-amber-800 font-medium">Warnings: {complianceSummary.warnings}</span>
          <span className="text-slate-300">·</span>
          <span className="text-red-700 font-semibold">Blocked: {complianceSummary.blocked}</span>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-md border text-xs ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="space-y-4">
        {items.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-8 text-center space-y-3">
            <p className="text-xs text-slate-500">No content items match this queue filter.</p>
            <button
              type="button"
              onClick={() => onNavigate('studio')}
              className="px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
            >
              Create Draft in Content Studio
            </button>
          </div>
        ) : (
          items.map((item) => {
            const isVersionApproved =
              item.approvalStatus === 'approved' && item.approvedVersion === item.version;
            const itemReport = getItemReport(item);
            const interception = interceptedById[item.id] || null;
            const overrideTargetAction: 'submit' | 'approve' =
              interception?.action || (item.approvalStatus === 'draft' ? 'submit' : 'approve');

            return (
              <div key={item.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold text-slate-900">{item.title}</span>
                    <span className="text-slate-500 font-mono tabular-nums ml-2">
                      {item.platform} · v{item.version} · {item.language}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-600">
                    <span className="capitalize font-medium text-slate-900">
                      {item.approvalStatus.replace(/_/g, ' ')}
                    </span>
                    {item.approvedByEmail && (
                      <span className="text-slate-500">· Approved by {item.approvedByEmail}</span>
                    )}
                  </div>
                </div>

                <p className="text-xs text-slate-700 whitespace-pre-line">{item.caption}</p>
                {item.hashtags?.length > 0 && (
                  <p className="text-[11px] text-slate-500">{item.hashtags.join(' ')}</p>
                )}

                <ComplianceValidatorPanel
                  report={itemReport}
                  loading={validatingId === item.id}
                  interceptedMessage={interception?.message || null}
                  compact
                  onRevalidate={() => handleRevalidateCompliance(item.id)}
                  canOwnerOverride={
                    userRole === 'owner' &&
                    item.approvalStatus !== 'published' &&
                    Boolean(interception || itemReport?.status === 'blocked')
                  }
                  ownerOverrideLabel={
                    overrideTargetAction === 'submit'
                      ? 'Owner Override & Submit'
                      : `Owner Override & Approve v${item.version}`
                  }
                  onOwnerOverride={() =>
                    handleTransition(item.id, overrideTargetAction, true)
                  }
                  overrideBusy={busyId === item.id}
                />

                {item.publishResult && (
                  <p className="text-xs font-mono text-slate-600">
                    Dispatch Result: {item.publishResult}
                  </p>
                )}

                {item.publishedPostUrl && (
                  <a
                    href={item.publishedPostUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-blue-700 hover:underline"
                  >
                    <span>Confirmed Publication Record</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}

                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
                  {item.approvalStatus === 'draft' && (
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => handleTransition(item.id, 'submit')}
                      className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                    >
                      Submit for Owner Review
                    </button>
                  )}

                  {canApprove && item.approvalStatus !== 'published' && !isVersionApproved && (
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => handleTransition(item.id, 'approve')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Approve v{item.version}</span>
                    </button>
                  )}

                  {canApprove && isVersionApproved && (
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => handlePublish(item.id, item.version)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Publish Approved v{item.version}</span>
                    </button>
                  )}

                  {canApprove && item.approvalStatus !== 'published' && (
                    <>
                      <input
                        type="text"
                        placeholder="Rejection note (optional)"
                        value={rejectReasons[item.id] || ''}
                        onChange={(e) =>
                          setRejectReasons({ ...rejectReasons, [item.id]: e.target.value })
                        }
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handleTransition(item.id, 'reject')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-md cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Immutable Approval Event Trail */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">
          Immutable Approval &amp; Publishing Ledger ({workspace.approvalEvents.length})
        </h2>
        {workspace.approvalEvents.length === 0 ? (
          <p className="text-xs text-slate-500">No approval transitions recorded yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto text-xs">
            {workspace.approvalEvents.map((ev) => (
              <div key={ev.id} className="py-2.5 flex items-center justify-between gap-4">
                <div>
                  <span className="font-medium text-slate-900">
                    Item #{ev.contentItemId} (v{ev.contentVersion}) · {ev.action}
                  </span>
                  <p className="text-slate-600">{ev.details}</p>
                </div>
                <div className="text-right font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                  <p>{ev.actorEmail}</p>
                  <p>{new Date(ev.createdAt).toLocaleString()}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export interface OwnerPermissionWrapperRenderContext {
  isOwner: boolean;
  inviteMember: (
    payload: ValidatedInviteMemberPayload
  ) => Promise<{ ok: boolean; member: OrgMember }>;
  updateMemberRole: (memberId: number, role: WorkspaceRole) => Promise<unknown>;
}

/**
 * Permission check wrapper for GovernanceAndAuditView.
 * Restricts rendering of owner-only controls and guards user addition / role mutation
 * API triggers so only users with the 'owner' role can successfully execute them.
 */
export function OwnerPermissionWrapper({
  userRole,
  fallback,
  children,
}: {
  userRole: WorkspaceRole;
  fallback?: React.ReactNode;
  children:
    | React.ReactNode
    | ((ctx: OwnerPermissionWrapperRenderContext) => React.ReactNode);
}) {
  const ownerAllowed = isOwnerRole(userRole);

  const guardedContext = useMemo<OwnerPermissionWrapperRenderContext>(() => {
    const inviteMember = createOwnerGuardedAction(
      userRole,
      async (payload: ValidatedInviteMemberPayload) =>
        apiRequest<{ ok: boolean; member: OrgMember }>('/api/v1/organisation/members', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      'invite workspace members'
    );

    const updateMemberRole = createOwnerGuardedAction(
      userRole,
      async (memberId: number, role: WorkspaceRole) =>
        apiRequest(`/api/v1/organisation/members/${memberId}/role`, {
          method: 'POST',
          body: JSON.stringify({ role }),
        }),
      'update member roles'
    );

    return {
      isOwner: ownerAllowed,
      inviteMember,
      updateMemberRole,
    };
  }, [ownerAllowed, userRole]);

  if (!ownerAllowed) {
    if (fallback !== undefined) {
      return <>{fallback}</>;
    }
    return (
      <div
        role="status"
        className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-3 text-xs text-amber-900"
      >
        <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold">Owner Permission Required</p>
          <p className="text-amber-800/90 mt-0.5">
            Your current role is <span className="font-mono capitalize">{userRole}</span>. Only workspace owners can invite new members or change access roles.
          </p>
        </div>
      </div>
    );
  }

  return <>{typeof children === 'function' ? children(guardedContext) : children}</>;
}

/**
 * Owner-only Add User form component for GovernanceAndAuditView.
 * Allows workspace owners to invite new members by email and assign manager, operator, or viewer roles.
 */
export function AddUserForm({
  userRole,
  existingEmails = [],
  onInviteMember,
  onSuccess,
}: {
  userRole: WorkspaceRole;
  existingEmails?: string[];
  onInviteMember: (
    payload: ValidatedInviteMemberPayload
  ) => Promise<{ ok: boolean; member: OrgMember }>;
  onSuccess?: () => Promise<void> | void;
}) {
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<InvitableMemberRole>('viewer');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const guardedSubmitInvite = useMemo(
    () =>
      createOwnerGuardedAction(
        userRole,
        async (payload: ValidatedInviteMemberPayload) => onInviteMember(payload),
        'invite workspace members'
      ),
    [onInviteMember, userRole]
  );

  const selectedRoleOption =
    INVITABLE_ROLE_OPTIONS.find((opt) => opt.value === role) || INVITABLE_ROLE_OPTIONS[2];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    const validation = validateInviteMemberInput({
      email,
      displayName,
      role,
      existingEmails,
    });
    if (!validation.ok) {
      setFormError(validation.error);
      return;
    }

    setSubmitting(true);
    try {
      await guardedSubmitInvite(validation.payload);
      setFormSuccess(
        `Invited ${validation.payload.email} as ${validation.payload.role}.`
      );
      setEmail('');
      setDisplayName('');
      setRole('viewer');
      if (onSuccess) {
        await onSuccess();
      }
    } catch (err: any) {
      if (err instanceof OwnerPermissionError) {
        setFormError(err.message);
      } else {
        setFormError(err?.message || 'Failed to invite team member.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3"
      aria-label="Add User Form"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-amber-700" />
          <h3 className="text-xs font-semibold text-slate-900">Invite New Member</h3>
        </div>
        <span className="text-[11px] text-slate-500">Owner-only action</span>
      </div>

      {formError && (
        <div className="p-2.5 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
          {formError}
        </div>
      )}

      {formSuccess && (
        <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{formSuccess}</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label
            htmlFor="invite-member-email"
            className="block text-[11px] font-medium text-slate-700 mb-1"
          >
            Member Email *
          </label>
          <input
            id="invite-member-email"
            type="email"
            required
            placeholder="teammate@paanagam.app"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={submitting}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
          />
        </div>
        <div>
          <label
            htmlFor="invite-member-name"
            className="block text-[11px] font-medium text-slate-700 mb-1"
          >
            Display Name (optional)
          </label>
          <input
            id="invite-member-name"
            type="text"
            placeholder="e.g. Karthik M"
            maxLength={160}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            disabled={submitting}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
          />
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="flex-1">
          <label
            htmlFor="invite-member-role"
            className="block text-[11px] font-medium text-slate-700 mb-1"
          >
            Assigned Role *
          </label>
          <select
            id="invite-member-role"
            value={role}
            onChange={(e) => setRole(e.target.value as InvitableMemberRole)}
            disabled={submitting}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
          >
            {INVITABLE_ROLE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label} — {opt.description}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-slate-500 mt-1">{selectedRoleOption.description}</p>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="px-4 py-2 text-xs font-medium text-white bg-amber-600 hover:bg-amber-700 rounded-md shadow-sm disabled:opacity-50 transition-colors flex items-center justify-center gap-1.5 cursor-pointer shrink-0 sm:mb-5"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{submitting ? 'Inviting...' : 'Invite Member'}</span>
        </button>
      </div>
    </form>
  );
}

export function GovernanceAndAuditView({
  workspace,
  members,
  userRole,
  onRefresh,
  viewMode = 'all',
}: {
  workspace: WorkspaceData;
  members: OrgMember[];
  userRole: WorkspaceRole;
  onRefresh: () => Promise<void>;
  viewMode?: 'all' | 'users' | 'audit';
}) {
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditEntityFilter, setAuditEntityFilter] = useState('all');

  const showUsers = viewMode === 'all' || viewMode === 'users';
  const showAudit = viewMode === 'all' || viewMode === 'audit';
  const showEmbeddedAdmin = viewMode === 'all';
  const embeddedPanelRole: 'owner' | 'manager' | 'operator' =
    userRole === 'owner' || userRole === 'administrator'
      ? 'owner'
      : userRole === 'manager'
        ? 'manager'
        : 'operator';

  const existingMemberEmails = useMemo(
    () => members.map((m) => m.email),
    [members]
  );

  const auditEntities = Array.from(
    new Set(workspace.auditLogs.map((l) => String(l.entityType || 'system')))
  ).sort();
  const auditQuery = auditSearch.trim().toLowerCase();
  const filteredAuditLogs = workspace.auditLogs.filter((log) => {
    if (auditEntityFilter !== 'all' && String(log.entityType || 'system') !== auditEntityFilter) {
      return false;
    }
    if (!auditQuery) return true;
    return (
      String(log.action || '').toLowerCase().includes(auditQuery) ||
      String(log.entityType || '').toLowerCase().includes(auditQuery) ||
      String(log.entityId || '').toLowerCase().includes(auditQuery)
    );
  });
  const filteredAiRuns = workspace.aiRuns.filter((run) => {
    if (!auditQuery) return true;
    return (
      String(run.agentName || '').toLowerCase().includes(auditQuery) ||
      String(run.model || '').toLowerCase().includes(auditQuery) ||
      String(run.status || '').toLowerCase().includes(auditQuery) ||
      String(run.outputSummary || run.inputSummary || '').toLowerCase().includes(auditQuery)
    );
  });

  const headingTitle =
    viewMode === 'users'
      ? 'Users, Team Roles & Permissions'
      : viewMode === 'audit'
        ? 'Security Audit Logs & AI Run Ledger'
        : 'Governance, Team Roles & Audit Logs';
  const headingSubtitle =
    viewMode === 'users'
      ? 'Organisation RBAC controls, role assignments, and workspace notifications.'
      : viewMode === 'audit'
        ? 'Immutable security audit history and AI agent execution ledger.'
        : 'Organisation RBAC controls, notification center, AI run ledger, and immutable security audit history.';

  const handleMarkRead = async (notifId: number) => {
    setBusyId(notifId);
    setError(null);
    try {
      await apiRequest(`/api/v1/notifications/${notifId}/read`, {
        method: 'POST',
        body: JSON.stringify({ restaurantId: workspace.restaurant.id }),
      });
      await onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to update notification.');
    } finally {
      setBusyId(null);
    }
  };

  const guardedRoleUpdate = useMemo(
    () =>
      createOwnerGuardedAction(
        userRole,
        async (memberId: number, role: WorkspaceRole) =>
          apiRequest(`/api/v1/organisation/members/${memberId}/role`, {
            method: 'POST',
            body: JSON.stringify({ role }),
          }),
        'update member roles'
      ),
    [userRole]
  );

  const handleRoleChange = async (memberId: number, role: WorkspaceRole) => {
    setBusyId(memberId);
    setError(null);
    try {
      await guardedRoleUpdate(memberId, role);
      await onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to update member role.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900">
          {headingTitle}
        </h1>
        <p className="text-sm text-slate-600 mt-1">{headingSubtitle}</p>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
          {error}
        </div>
      )}

      {showUsers && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Team Members RBAC */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Users className="w-4 h-4 text-slate-500" />
                <span>Workspace Access &amp; RBAC ({members.length})</span>
              </h2>
              <span className="text-[11px] font-mono text-slate-500 capitalize">
                Role: {userRole}
              </span>
            </div>

            <OwnerPermissionWrapper userRole={userRole}>
              {({ inviteMember }) => (
                <AddUserForm
                  userRole={userRole}
                  existingEmails={existingMemberEmails}
                  onInviteMember={inviteMember}
                  onSuccess={onRefresh}
                />
              )}
            </OwnerPermissionWrapper>

            <div className="divide-y divide-slate-100 text-xs">
              {members.map((m) => (
                <div key={m.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-slate-900 truncate">{m.displayName}</p>
                      {m.status && m.status !== 'active' && (
                        <span className="text-[10px] font-medium uppercase tracking-wide text-amber-800 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
                          {m.status}
                        </span>
                      )}
                    </div>
                    <p className="text-slate-500 font-mono truncate">{m.email}</p>
                  </div>
                  <OwnerPermissionWrapper
                    userRole={userRole}
                    fallback={<span className="capitalize text-slate-700 shrink-0">{m.role}</span>}
                  >
                    <select
                      disabled={busyId === m.id}
                      value={m.role}
                      onChange={(e) => handleRoleChange(m.id, e.target.value as WorkspaceRole)}
                      aria-label={`Role for ${m.email}`}
                      className="px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white capitalize shrink-0"
                    >
                      <option value="owner">owner</option>
                      <option value="manager">manager</option>
                      <option value="operator">operator</option>
                      <option value="viewer">viewer</option>
                    </select>
                  </OwnerPermissionWrapper>
                </div>
              ))}
            </div>
          </div>

          {/* Notifications */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Bell className="w-4 h-4 text-slate-500" />
              <span>Notifications ({workspace.notifications.length})</span>
            </h2>
            {workspace.notifications.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">No notifications recorded.</p>
            ) : (
              <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto text-xs">
                {workspace.notifications.map((n) => (
                  <div key={n.id} className="py-2.5 flex items-start justify-between gap-3">
                    <div>
                      <p className={`font-medium ${n.isRead ? 'text-slate-600' : 'text-slate-900'}`}>
                        {n.title}
                      </p>
                      <p className="text-slate-500">{n.message}</p>
                    </div>
                    {!n.isRead && (
                      <button
                        type="button"
                        disabled={busyId === n.id}
                        onClick={() => handleMarkRead(n.id)}
                        className="px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded cursor-pointer shrink-0"
                      >
                        Mark Read
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {showEmbeddedAdmin && (
        <>
          {/* Central AI Provider Administration & Telemetry */}
          <AiAdminPanel
            restaurantId={workspace.restaurant.id}
            userRole={embeddedPanelRole}
            onUpdated={onRefresh}
          />

          {/* Standalone Android & Windows PC Device Management & Two-Way Sync Console */}
          <DeviceAndSyncAdminPanel
            restaurantId={workspace.restaurant.id}
            userRole={embeddedPanelRole}
            onUpdated={onRefresh}
          />
        </>
      )}

      {/* AI Execution Runs & Immutable Audit Trail */}
      {showAudit && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center gap-3 text-xs">
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Search audit actions, entities, AI agents, models, or status..."
              className="flex-1 px-3 py-2 border border-slate-300 rounded-md text-xs"
            />
            <select
              value={auditEntityFilter}
              onChange={(e) => setAuditEntityFilter(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-md bg-white text-xs"
            >
              <option value="all">All Entity Types ({workspace.auditLogs.length})</option>
              {auditEntities.map((ent) => (
                <option key={ent} value={ent}>
                  {ent}
                </option>
              ))}
            </select>
            {(auditSearch || auditEntityFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setAuditSearch('');
                  setAuditEntityFilter('all');
                }}
                className="px-3 py-2 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Reset Filters
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">
                AI Run History ({filteredAiRuns.length}/{workspace.aiRuns.length})
              </h2>
              {filteredAiRuns.length === 0 ? (
                <p className="text-xs text-slate-500">
                  {workspace.aiRuns.length === 0
                    ? 'No AI agent runs logged yet.'
                    : 'No AI runs match the current search filter.'}
                </p>
              ) : (
                <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto text-xs">
                  {filteredAiRuns.map((run) => (
                    <div key={run.id} className="py-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 truncate">
                          {run.agentName} · <span className="font-mono text-slate-500">{run.model}</span>
                        </p>
                        <p className="text-slate-600 truncate">{run.outputSummary || run.inputSummary}</p>
                      </div>
                      <div className="text-right font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                        <p>{run.durationMs} ms</p>
                        <p>{run.status}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-slate-500" />
                <span>
                  Immutable Security Audit Trail ({filteredAuditLogs.length}/{workspace.auditLogs.length})
                </span>
              </h2>
              {filteredAuditLogs.length === 0 ? (
                <p className="text-xs text-slate-500">
                  {workspace.auditLogs.length === 0
                    ? 'No audit entries logged yet.'
                    : 'No audit entries match the current search/entity filter.'}
                </p>
              ) : (
                <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto text-xs">
                  {filteredAuditLogs.map((log) => (
                    <div key={log.id} className="py-2.5 flex items-start justify-between gap-3">
                      <div>
                        <p className="font-mono font-medium text-slate-900">{log.action}</p>
                        <p className="text-slate-500">
                          {log.entityType} #{log.entityId}
                        </p>
                      </div>
                      <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                        {new Date(log.createdAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
