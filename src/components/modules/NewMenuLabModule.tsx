import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChefHat,
  ClipboardCheck,
  FlaskConical,
  Lock,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { apiRequest, type WorkspaceData } from '../../lib/api';

interface ProposedIngredientLine {
  name: string;
  role: string;
  usesExistingInventory: boolean;
  estimatedQty?: string;
}

interface NewMenuProposalRecord {
  id: string;
  restaurantId: number;
  name: string;
  tamilName: string;
  category: string;
  conceptSummary: string;
  localDemandRationale: string;
  suggestedIngredients: ProposedIngredientLine[];
  proposedSellingPriceInr: number | null;
  targetFoodCostPct: number | null;
  stage:
    | 'proposed'
    | 'sent_to_sop'
    | 'bom_verified'
    | 'in_trial'
    | 'owner_approved'
    | 'published'
    | 'archived';
  source: 'gemini_proposal' | 'owner_manual';
  groundedInPosData: boolean;
  sopDispatchStatus: 'not_sent' | 'dispatched' | 'queued_sop_offline' | 'failed';
  sopDispatchMessage: string | null;
  sopDispatchedAt: string | null;
  sopBom: {
    verified: boolean;
    verifiedAt: string;
    sopReferenceId: string | null;
    batchYieldPortions: number | null;
    verifiedUnitCostInr: number | null;
    prepTimeMinutes: number | null;
    sopNotes: string | null;
  } | null;
  trial: {
    status: 'not_started' | 'active_trial' | 'completed';
    startedAt: string | null;
    endedAt: string | null;
    trialSellingPriceInr: number | null;
    ordersServed: number | null;
    revenueInr: number | null;
    repeatOrderRatePct: number | null;
    guestFeedbackSummary: string | null;
  };
  ownerApproval: {
    approved: boolean;
    approvedAt: string | null;
    approvedByUid: string | null;
    approvedByEmail: string | null;
    approvedSellingPriceInr: number | null;
    approvalNote: string | null;
  };
  createdAt: string;
  updatedAt: string;
}

interface NewMenuLabPayload {
  checkedAt: string;
  posDataAvailable: boolean;
  posLastReceivedAt: string | null;
  existingMenuCount: number;
  proposals: NewMenuProposalRecord[];
}

const STAGE_LABELS: Record<NewMenuProposalRecord['stage'], string> = {
  proposed: '1. Proposed Concept',
  sent_to_sop: '2. Sent to SOP',
  bom_verified: '3. SOP BOM Verified',
  in_trial: '4. Trial Menu Active',
  owner_approved: '5. Owner Approved',
  published: '6. Published to Menu',
  archived: 'Archived',
};

export function NewMenuLabModule({
  workspace,
  userRole,
  onRefresh,
}: {
  workspace: WorkspaceData;
  userRole: 'owner' | 'manager' | 'operator';
  onRefresh: () => Promise<void>;
}) {
  const restaurantId = workspace.restaurant.id;
  const isOwner = userRole === 'owner';

  const [lab, setLab] = useState<NewMenuLabPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [focusGoal, setFocusGoal] = useState('');
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualForm, setManualForm] = useState({
    name: '',
    tamilName: '',
    category: 'Heritage Beverage',
    conceptSummary: '',
    localDemandRationale: '',
    proposedSellingPriceInr: '',
    targetFoodCostPct: '28',
  });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedBomId, setExpandedBomId] = useState<string | null>(null);
  const [expandedTrialId, setExpandedTrialId] = useState<string | null>(null);
  const [expandedApproveId, setExpandedApproveId] = useState<string | null>(null);
  const [bomDraft, setBomDraft] = useState({
    sopReferenceId: '',
    batchYieldPortions: '10',
    verifiedUnitCostInr: '',
    prepTimeMinutes: '',
    sopNotes: '',
  });
  const [trialDraft, setTrialDraft] = useState({
    status: 'active_trial' as 'not_started' | 'active_trial' | 'completed',
    trialSellingPriceInr: '',
    ordersServed: '',
    revenueInr: '',
    repeatOrderRatePct: '',
    guestFeedbackSummary: '',
  });
  const [approveDraft, setApproveDraft] = useState({
    approvedSellingPriceInr: '',
    approvalNote: '',
    ownerConfirmed: false,
  });
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadLab = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<NewMenuLabPayload>(
        `/api/v1/restaurants/${restaurantId}/master/new-menu-lab`
      );
      setLab(data);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Unable to load New Menu Lab.' });
    } finally {
      setLoading(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    void loadLab();
  }, [loadLab]);

  const handleGenerateGeminiProposals = async () => {
    setGenerating(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        proposals: NewMenuProposalRecord[];
        modelUsed: string;
        error?: string;
      }>(`/api/v1/restaurants/${restaurantId}/master/new-menu-lab/propose-ai`, {
        method: 'POST',
        body: JSON.stringify({ focusGoal: focusGoal.trim() || undefined }),
      });
      if (res.ok) {
        setFeedback({
          type: 'ok',
          text: `Generated ${res.proposals.length} grounded menu proposal(s) via built-in Gemini (${res.modelUsed}). Send any item to SOP for BOM & yield verification.`,
        });
        setFocusGoal('');
        await loadLab();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Gemini could not generate menu proposals.' });
      }
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Gemini menu proposal request failed.' });
    } finally {
      setGenerating(false);
    }
  };

  const handleCreateManualProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualForm.name.trim() || !manualForm.conceptSummary.trim()) return;
    setBusyId('manual');
    setFeedback(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/master/new-menu-lab/proposals`, {
        method: 'POST',
        body: JSON.stringify({
          name: manualForm.name.trim(),
          tamilName: manualForm.tamilName.trim(),
          category: manualForm.category.trim(),
          conceptSummary: manualForm.conceptSummary.trim(),
          localDemandRationale: manualForm.localDemandRationale.trim(),
          proposedSellingPriceInr: manualForm.proposedSellingPriceInr
            ? Number(manualForm.proposedSellingPriceInr)
            : null,
          targetFoodCostPct: manualForm.targetFoodCostPct ? Number(manualForm.targetFoodCostPct) : null,
        }),
      });
      setManualForm({
        name: '',
        tamilName: '',
        category: 'Heritage Beverage',
        conceptSummary: '',
        localDemandRationale: '',
        proposedSellingPriceInr: '',
        targetFoodCostPct: '28',
      });
      setShowManualForm(false);
      setFeedback({ type: 'ok', text: 'Manual menu proposal added to New Menu Lab.' });
      await loadLab();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to add menu proposal.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleSendToSop = async (proposalId: string) => {
    setBusyId(proposalId);
    setFeedback(null);
    try {
      const res = await apiRequest<{ ok: boolean; dispatchMessage: string }>(
        `/api/v1/restaurants/${restaurantId}/master/new-menu-lab/proposals/${proposalId}/send-to-sop`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setFeedback({ type: res.ok ? 'ok' : 'err', text: res.dispatchMessage });
      await loadLab();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'SOP dispatch failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveBom = async (proposalId: string) => {
    setBusyId(proposalId);
    setFeedback(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/master/new-menu-lab/proposals/${proposalId}/bom`,
        {
          method: 'POST',
          body: JSON.stringify({
            sopReferenceId: bomDraft.sopReferenceId.trim() || null,
            batchYieldPortions: Number(bomDraft.batchYieldPortions),
            verifiedUnitCostInr: Number(bomDraft.verifiedUnitCostInr),
            prepTimeMinutes: bomDraft.prepTimeMinutes ? Number(bomDraft.prepTimeMinutes) : null,
            sopNotes: bomDraft.sopNotes.trim() || null,
          }),
        }
      );
      setExpandedBomId(null);
      setFeedback({ type: 'ok', text: 'SOP verified BOM & batch yield recorded.' });
      await loadLab();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to save SOP BOM verification.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveTrial = async (proposalId: string) => {
    setBusyId(proposalId);
    setFeedback(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/master/new-menu-lab/proposals/${proposalId}/trial`,
        {
          method: 'POST',
          body: JSON.stringify({
            status: trialDraft.status,
            trialSellingPriceInr: trialDraft.trialSellingPriceInr
              ? Number(trialDraft.trialSellingPriceInr)
              : null,
            ordersServed: trialDraft.ordersServed !== '' ? Number(trialDraft.ordersServed) : null,
            revenueInr: trialDraft.revenueInr !== '' ? Number(trialDraft.revenueInr) : null,
            repeatOrderRatePct:
              trialDraft.repeatOrderRatePct !== '' ? Number(trialDraft.repeatOrderRatePct) : null,
            guestFeedbackSummary: trialDraft.guestFeedbackSummary.trim() || null,
          }),
        }
      );
      setExpandedTrialId(null);
      setFeedback({ type: 'ok', text: 'Trial menu performance updated.' });
      await loadLab();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to update trial performance.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleOwnerApprove = async (proposalId: string) => {
    setBusyId(proposalId);
    setFeedback(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/master/new-menu-lab/proposals/${proposalId}/approve`,
        {
          method: 'POST',
          body: JSON.stringify({
            ownerConfirmed: approveDraft.ownerConfirmed,
            approvedSellingPriceInr: Number(approveDraft.approvedSellingPriceInr),
            approvalNote: approveDraft.approvalNote.trim() || null,
          }),
        }
      );
      setExpandedApproveId(null);
      setApproveDraft({ approvedSellingPriceInr: '', approvalNote: '', ownerConfirmed: false });
      setFeedback({
        type: 'ok',
        text: 'Owner approval recorded. You can now publish this approved dish to the active menu.',
      });
      await loadLab();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Owner approval failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handlePublishApproved = async (proposalId: string) => {
    setBusyId(proposalId);
    setFeedback(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/master/new-menu-lab/proposals/${proposalId}/publish`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setFeedback({ type: 'ok', text: 'Approved item published to the active restaurant menu.' });
      await Promise.all([loadLab(), onRefresh()]);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Menu publish failed.' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Gemini Ideation Controls */}
      <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-bold text-[#3B261C] dark:text-[#FFF8E7] flex items-center gap-2">
              <FlaskConical className="w-5 h-5 text-[#C66A32] dark:text-[#D6A437]" />
              <span>New Menu Lab (Gemini → SOP BOM → Trial → Owner Approval)</span>
            </h1>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-1">
              Propose new dishes reusing pantry ingredients, dispatch recipes to Paanagam SOP for verified BOM &amp; yield, track trial performance, and require explicit owner approval before any menu publish or selling price change.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowManualForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Manual Concept</span>
            </button>
            <button
              type="button"
              onClick={() => void loadLab()}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Truthful POS Data Context Banner */}
        <div className="rounded-lg bg-[#FFF8E7] dark:bg-[#2C1E17] border border-[#E8DEC8] dark:border-[#3E2B21] p-3 text-xs flex flex-wrap items-center justify-between gap-2">
          <span className="text-[#3B261C] dark:text-[#FFF8E7]">
            Menu catalog: <strong>{lab?.existingMenuCount ?? workspace.menuItems.length}</strong> items ·{' '}
            POS telemetry:{' '}
            {lab?.posDataAvailable ? (
              <strong className="text-emerald-700 dark:text-emerald-400">
                Live POS summary received ({lab.posLastReceivedAt ? new Date(lab.posLastReceivedAt).toLocaleString() : 'recent'})
              </strong>
            ) : (
              <span className="text-[#6B5142] dark:text-[#D4C2AD]">
                No live POS sales push received yet (proposals will NOT fabricate sales or BOM costs)
              </span>
            )}
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#C66A32] dark:text-[#D6A437]">
            <Lock className="w-3 h-3" />
            <span>Owner approval locked before publish</span>
          </span>
        </div>

        {/* Built-in Gemini Proposal Generator */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={focusGoal}
            onChange={(e) => setFocusGoal(e.target.value)}
            placeholder="Optional focus (e.g. Summer palm-jaggery coolers reusing karupatti & ginger, ₹60–₹110)"
            className="flex-1 px-3 py-2 text-xs rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C] text-[#3B261C] dark:text-[#FFF8E7]"
          />
          <button
            type="button"
            disabled={generating}
            onClick={() => void handleGenerateGeminiProposals()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[40px] rounded-lg bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] text-xs font-semibold disabled:opacity-60 cursor-pointer shrink-0"
          >
            <Sparkles className={`w-3.5 h-3.5 ${generating ? 'animate-spin' : ''}`} />
            <span>{generating ? 'Generating with Gemini...' : 'Propose New Dishes (Gemini)'}</span>
          </button>
        </div>

        {feedback && (
          <div
            className={`rounded-lg border px-3.5 py-2.5 text-xs ${
              feedback.type === 'ok'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                : 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {showManualForm && (
          <form
            onSubmit={handleCreateManualProposal}
            className="pt-4 border-t border-[#E8DEC8] dark:border-[#3E2B21] space-y-3 text-xs"
          >
            <p className="font-semibold text-[#3B261C] dark:text-[#FFF8E7]">Add Manual New Menu Concept</p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="text"
                required
                placeholder="Dish Name (English) *"
                value={manualForm.name}
                onChange={(e) => setManualForm({ ...manualForm, name: e.target.value })}
                className="px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C]"
              />
              <input
                type="text"
                placeholder="Tamil Name (தமிழ் பெயர்)"
                value={manualForm.tamilName}
                onChange={(e) => setManualForm({ ...manualForm, tamilName: e.target.value })}
                className="px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C]"
              />
              <input
                type="text"
                placeholder="Category"
                value={manualForm.category}
                onChange={(e) => setManualForm({ ...manualForm, category: e.target.value })}
                className="px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C]"
              />
              <input
                type="number"
                placeholder="Suggested Trial Price (₹)"
                value={manualForm.proposedSellingPriceInr}
                onChange={(e) => setManualForm({ ...manualForm, proposedSellingPriceInr: e.target.value })}
                className="px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C]"
              />
              <input
                type="number"
                placeholder="Target Food Cost %"
                value={manualForm.targetFoodCostPct}
                onChange={(e) => setManualForm({ ...manualForm, targetFoodCostPct: e.target.value })}
                className="px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C]"
              />
              <input
                type="text"
                placeholder="Local Demand Rationale"
                value={manualForm.localDemandRationale}
                onChange={(e) => setManualForm({ ...manualForm, localDemandRationale: e.target.value })}
                className="px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C]"
              />
            </div>
            <textarea
              rows={2}
              required
              placeholder="Concept & ingredient reuse summary *"
              value={manualForm.conceptSummary}
              onChange={(e) => setManualForm({ ...manualForm, conceptSummary: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowManualForm(false)}
                className="px-3 py-1.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === 'manual'}
                className="px-4 py-1.5 rounded-lg bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] text-xs font-semibold cursor-pointer"
              >
                Save Concept
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Proposal Cards */}
      {loading && !lab ? (
        <div className="h-40 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] animate-pulse" />
      ) : (lab?.proposals?.length || 0) === 0 ? (
        <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-8 text-center space-y-2">
          <ChefHat className="w-8 h-8 mx-auto text-[#C66A32] dark:text-[#D6A437]" />
          <p className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
            No menu lab concepts created yet
          </p>
          <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] max-w-md mx-auto">
            Click <strong>Propose New Dishes (Gemini)</strong> to generate ideas tailored to Paanagam Café&apos;s existing menu and local demand, or add a concept manually.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {lab!.proposals.map((p) => {
            const actualFoodCostPct =
              p.sopBom?.verifiedUnitCostInr != null &&
              (p.ownerApproval.approvedSellingPriceInr || p.proposedSellingPriceInr)
                ? Number(
                    (
                      (p.sopBom.verifiedUnitCostInr /
                        Number(p.ownerApproval.approvedSellingPriceInr || p.proposedSellingPriceInr)) *
                      100
                    ).toFixed(1)
                  )
                : null;

            return (
              <div
                key={p.id}
                className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-base font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                        {p.name}
                        {p.tamilName ? ` (${p.tamilName})` : ''}
                      </h3>
                      <span className="text-[11px] font-mono font-semibold text-[#C66A32] dark:text-[#D6A437]">
                        {STAGE_LABELS[p.stage]}
                      </span>
                    </div>
                    <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-1">{p.conceptSummary}</p>
                    {p.localDemandRationale && (
                      <p className="text-[11px] text-[#8E7463] dark:text-[#B8A590] mt-1">
                        Demand signal: {p.localDemandRationale}
                      </p>
                    )}
                  </div>
                  <div className="text-right text-xs font-mono tabular-nums shrink-0 space-y-0.5">
                    <p className="font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                      {p.ownerApproval.approvedSellingPriceInr
                        ? `Approved ₹${p.ownerApproval.approvedSellingPriceInr}`
                        : p.proposedSellingPriceInr
                          ? `Proposed ₹${p.proposedSellingPriceInr}`
                          : 'Price TBD'}
                    </p>
                    <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                      {p.category} · {p.source === 'gemini_proposal' ? 'Gemini' : 'Manual'}
                    </p>
                  </div>
                </div>

                {/* Ingredients */}
                {p.suggestedIngredients.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {p.suggestedIngredients.map((ing, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded bg-[#FFF8E7] dark:bg-[#2C1E17] border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7]"
                      >
                        {ing.name}
                        {ing.estimatedQty ? ` (${ing.estimatedQty})` : ''}
                        {ing.usesExistingInventory ? ' · Pantry' : ' · New'}
                      </span>
                    ))}
                  </div>
                )}

                {/* 3-Column Workflow Telemetry: SOP BOM | Trial Performance | Owner Approval */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-lg bg-[#FFF8E7]/70 dark:bg-[#1C130E] border border-[#E8DEC8] dark:border-[#3E2B21] p-3 space-y-1">
                    <p className="font-semibold text-[#3B261C] dark:text-[#FFF8E7] flex items-center gap-1.5">
                      <ClipboardCheck className="w-3.5 h-3.5 text-[#C66A32] dark:text-[#D6A437]" />
                      <span>SOP BOM &amp; Yield</span>
                    </p>
                    {p.sopBom ? (
                      <div className="text-[#6B5142] dark:text-[#D4C2AD] space-y-0.5 tabular-nums">
                        <p>Verified Unit Cost: ₹{p.sopBom.verifiedUnitCostInr}</p>
                        <p>Batch Yield: {p.sopBom.batchYieldPortions} portions</p>
                        {actualFoodCostPct !== null && <p>Actual Food Cost: {actualFoodCostPct}%</p>}
                        {p.sopBom.sopReferenceId && <p className="font-mono text-[11px]">Ref: {p.sopBom.sopReferenceId}</p>}
                      </div>
                    ) : (
                      <p className="text-[#6B5142] dark:text-[#D4C2AD]">
                        {p.sopDispatchMessage || 'Not yet dispatched to SOP. Awaiting verified BOM & yield.'}
                      </p>
                    )}
                  </div>

                  <div className="rounded-lg bg-[#FFF8E7]/70 dark:bg-[#1C130E] border border-[#E8DEC8] dark:border-[#3E2B21] p-3 space-y-1">
                    <p className="font-semibold text-[#3B261C] dark:text-[#FFF8E7] flex items-center gap-1.5">
                      <TrendingUp className="w-3.5 h-3.5 text-[#C66A32] dark:text-[#D6A437]" />
                      <span>Trial Menu Performance</span>
                    </p>
                    {p.trial.status === 'not_started' ? (
                      <p className="text-[#6B5142] dark:text-[#D4C2AD]">No trial run recorded yet.</p>
                    ) : (
                      <div className="text-[#6B5142] dark:text-[#D4C2AD] space-y-0.5 tabular-nums">
                        <p className="capitalize">Status: {p.trial.status.replace('_', ' ')}</p>
                        <p>
                          Orders: {p.trial.ordersServed ?? 'N/A'} · Revenue:{' '}
                          {p.trial.revenueInr != null ? `₹${p.trial.revenueInr}` : 'N/A'}
                        </p>
                        {p.trial.guestFeedbackSummary && <p>{p.trial.guestFeedbackSummary}</p>}
                      </div>
                    )}
                  </div>

                  <div className="rounded-lg bg-[#FFF8E7]/70 dark:bg-[#1C130E] border border-[#E8DEC8] dark:border-[#3E2B21] p-3 space-y-1">
                    <p className="font-semibold text-[#3B261C] dark:text-[#FFF8E7] flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#C66A32] dark:text-[#D6A437]" />
                      <span>Owner Approval Gate</span>
                    </p>
                    {p.ownerApproval.approved ? (
                      <div className="text-emerald-700 dark:text-emerald-400 space-y-0.5">
                        <p className="font-semibold">
                          Approved at ₹{p.ownerApproval.approvedSellingPriceInr}
                        </p>
                        <p className="text-[11px]">{p.ownerApproval.approvedByEmail}</p>
                        {p.stage === 'published' && (
                          <p className="inline-flex items-center gap-1 text-[11px]">
                            <CheckCircle2 className="w-3 h-3" /> Published to Menu
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-[#6B5142] dark:text-[#D4C2AD]">
                        Explicit owner confirmation required before menu publish or price update.
                      </p>
                    )}
                  </div>
                </div>

                {/* Action Bar */}
                {isOwner && p.stage !== 'published' && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E8DEC8] dark:border-[#3E2B21]">
                    <button
                      type="button"
                      disabled={busyId === p.id}
                      onClick={() => void handleSendToSop(p.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{p.sopDispatchedAt ? 'Re-send to SOP' : 'Send Recipe to SOP'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setExpandedBomId(expandedBomId === p.id ? null : p.id);
                        setBomDraft({
                          sopReferenceId: p.sopBom?.sopReferenceId || '',
                          batchYieldPortions: String(p.sopBom?.batchYieldPortions ?? 10),
                          verifiedUnitCostInr: String(p.sopBom?.verifiedUnitCostInr ?? ''),
                          prepTimeMinutes: String(p.sopBom?.prepTimeMinutes ?? ''),
                          sopNotes: p.sopBom?.sopNotes || '',
                        });
                      }}
                      className="px-3 py-1.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] cursor-pointer"
                    >
                      Record SOP BOM &amp; Yield
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setExpandedTrialId(expandedTrialId === p.id ? null : p.id);
                        setTrialDraft({
                          status: p.trial.status === 'not_started' ? 'active_trial' : p.trial.status,
                          trialSellingPriceInr: String(
                            p.trial.trialSellingPriceInr ?? p.proposedSellingPriceInr ?? ''
                          ),
                          ordersServed: p.trial.ordersServed != null ? String(p.trial.ordersServed) : '',
                          revenueInr: p.trial.revenueInr != null ? String(p.trial.revenueInr) : '',
                          repeatOrderRatePct:
                            p.trial.repeatOrderRatePct != null ? String(p.trial.repeatOrderRatePct) : '',
                          guestFeedbackSummary: p.trial.guestFeedbackSummary || '',
                        });
                      }}
                      className="px-3 py-1.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] cursor-pointer"
                    >
                      Update Trial Results
                    </button>

                    {!p.ownerApproval.approved ? (
                      <button
                        type="button"
                        onClick={() => {
                          setExpandedApproveId(expandedApproveId === p.id ? null : p.id);
                          setApproveDraft({
                            approvedSellingPriceInr: String(
                              p.trial.trialSellingPriceInr ?? p.proposedSellingPriceInr ?? ''
                            ),
                            approvalNote: '',
                            ownerConfirmed: false,
                          });
                        }}
                        className="px-3.5 py-1.5 rounded-lg bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] text-xs font-semibold cursor-pointer"
                      >
                        Owner Approve Price &amp; Dish
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === p.id}
                        onClick={() => void handlePublishApproved(p.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Publish Approved Dish to Menu</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Inline SOP BOM Form */}
                {expandedBomId === p.id && (
                  <div className="rounded-lg bg-[#FFF8E7] dark:bg-[#1C130E] p-3.5 space-y-2.5 text-xs border border-[#E8DEC8] dark:border-[#3E2B21]">
                    <p className="font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                      Record Verified SOP BOM &amp; Yield
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <input
                        type="text"
                        placeholder="SOP Ref ID"
                        value={bomDraft.sopReferenceId}
                        onChange={(e) => setBomDraft({ ...bomDraft, sopReferenceId: e.target.value })}
                        className="px-2.5 py-1.5 rounded border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712]"
                      />
                      <input
                        type="number"
                        placeholder="Batch Yield Portions *"
                        value={bomDraft.batchYieldPortions}
                        onChange={(e) => setBomDraft({ ...bomDraft, batchYieldPortions: e.target.value })}
                        className="px-2.5 py-1.5 rounded border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712]"
                      />
                      <input
                        type="number"
                        step="0.5"
                        placeholder="Verified Unit Cost (₹) *"
                        value={bomDraft.verifiedUnitCostInr}
                        onChange={(e) => setBomDraft({ ...bomDraft, verifiedUnitCostInr: e.target.value })}
                        className="px-2.5 py-1.5 rounded border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712]"
                      />
                      <input
                        type="number"
                        placeholder="Prep Time (min)"
                        value={bomDraft.prepTimeMinutes}
                        onChange={(e) => setBomDraft({ ...bomDraft, prepTimeMinutes: e.target.value })}
                        className="px-2.5 py-1.5 rounded border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712]"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedBomId(null)}
                        className="px-3 py-1 rounded border border-[#E8DEC8] dark:border-[#3E2B21] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveBom(p.id)}
                        className="px-3 py-1 rounded bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] font-semibold cursor-pointer"
                      >
                        Save Verified BOM
                      </button>
                    </div>
                  </div>
                )}

                {/* Inline Trial Form */}
                {expandedTrialId === p.id && (
                  <div className="rounded-lg bg-[#FFF8E7] dark:bg-[#1C130E] p-3.5 space-y-2.5 text-xs border border-[#E8DEC8] dark:border-[#3E2B21]">
                    <p className="font-semibold text-[#3B261C] dark:text-[#FFF8E7]">Trial Performance Tracking</p>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <select
                        value={trialDraft.status}
                        onChange={(e) => setTrialDraft({ ...trialDraft, status: e.target.value as any })}
                        className="px-2.5 py-1.5 rounded border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712]"
                      >
                        <option value="active_trial">Active Trial</option>
                        <option value="completed">Trial Completed</option>
                      </select>
                      <input
                        type="number"
                        placeholder="Trial Price (₹)"
                        value={trialDraft.trialSellingPriceInr}
                        onChange={(e) => setTrialDraft({ ...trialDraft, trialSellingPriceInr: e.target.value })}
                        className="px-2.5 py-1.5 rounded border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712]"
                      />
                      <input
                        type="number"
                        placeholder="Orders Served"
                        value={trialDraft.ordersServed}
                        onChange={(e) => setTrialDraft({ ...trialDraft, ordersServed: e.target.value })}
                        className="px-2.5 py-1.5 rounded border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712]"
                      />
                      <input
                        type="number"
                        placeholder="Trial Revenue (₹)"
                        value={trialDraft.revenueInr}
                        onChange={(e) => setTrialDraft({ ...trialDraft, revenueInr: e.target.value })}
                        className="px-2.5 py-1.5 rounded border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712]"
                      />
                    </div>
                    <input
                      type="text"
                      placeholder="Guest feedback summary"
                      value={trialDraft.guestFeedbackSummary}
                      onChange={(e) => setTrialDraft({ ...trialDraft, guestFeedbackSummary: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712]"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedTrialId(null)}
                        className="px-3 py-1 rounded border border-[#E8DEC8] dark:border-[#3E2B21] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveTrial(p.id)}
                        className="px-3 py-1 rounded bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] font-semibold cursor-pointer"
                      >
                        Save Trial Metrics
                      </button>
                    </div>
                  </div>
                )}

                {/* Inline Explicit Owner Approval Form */}
                {expandedApproveId === p.id && (
                  <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 p-3.5 space-y-2.5 text-xs border border-amber-300 dark:border-amber-800">
                    <p className="font-semibold text-amber-950 dark:text-amber-100 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>Explicit Owner Approval Required</span>
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="number"
                        placeholder="Final Approved Selling Price (₹) *"
                        value={approveDraft.approvedSellingPriceInr}
                        onChange={(e) =>
                          setApproveDraft({ ...approveDraft, approvedSellingPriceInr: e.target.value })
                        }
                        className="px-2.5 py-1.5 rounded border border-amber-300 dark:border-amber-800 bg-white dark:bg-[#221712]"
                      />
                      <input
                        type="text"
                        placeholder="Owner approval note (optional)"
                        value={approveDraft.approvalNote}
                        onChange={(e) => setApproveDraft({ ...approveDraft, approvalNote: e.target.value })}
                        className="px-2.5 py-1.5 rounded border border-amber-300 dark:border-amber-800 bg-white dark:bg-[#221712]"
                      />
                    </div>
                    <label className="inline-flex items-center gap-2 text-amber-950 dark:text-amber-100 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={approveDraft.ownerConfirmed}
                        onChange={(e) =>
                          setApproveDraft({ ...approveDraft, ownerConfirmed: e.target.checked })
                        }
                      />
                      <span>
                        I explicitly approve this new dish and selling price as the workspace owner.
                      </span>
                    </label>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedApproveId(null)}
                        className="px-3 py-1 rounded border border-amber-300 dark:border-amber-800 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={!approveDraft.ownerConfirmed || !approveDraft.approvedSellingPriceInr}
                        onClick={() => void handleOwnerApprove(p.id)}
                        className="px-3.5 py-1.5 rounded bg-emerald-700 text-white font-semibold disabled:opacity-50 cursor-pointer"
                      >
                        Confirm Owner Approval
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
