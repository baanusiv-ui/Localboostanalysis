import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { sanitizeConnectionError } from './connection-registry.ts';
import { executeAIRouterJson, shouldUseAIRouterForText } from './airouter-provider.ts';
import { getInMemoryHubTelemetryState } from './hub-telemetry-service.ts';
import { loadRegistryStore } from './ecosystem-registry.ts';
import { signAppRequest } from '../lib/pos-handshake.ts';

export type NewMenuProposalStage =
  | 'proposed'
  | 'sent_to_sop'
  | 'bom_verified'
  | 'in_trial'
  | 'owner_approved'
  | 'published'
  | 'archived';

export interface ProposedIngredientLine {
  name: string;
  role: string;
  usesExistingInventory: boolean;
  estimatedQty?: string;
}

export interface SopBomVerification {
  verified: boolean;
  verifiedAt: string;
  sopReferenceId: string | null;
  batchYieldPortions: number | null;
  verifiedUnitCostInr: number | null;
  prepTimeMinutes: number | null;
  sopNotes: string | null;
}

export interface TrialPerformanceSnapshot {
  status: 'not_started' | 'active_trial' | 'completed';
  startedAt: string | null;
  endedAt: string | null;
  trialSellingPriceInr: number | null;
  ordersServed: number | null;
  revenueInr: number | null;
  repeatOrderRatePct: number | null;
  guestFeedbackSummary: string | null;
}

export interface OwnerApprovalRecord {
  approved: boolean;
  approvedAt: string | null;
  approvedByUid: string | null;
  approvedByEmail: string | null;
  approvedSellingPriceInr: number | null;
  approvalNote: string | null;
}

export interface NewMenuProposalRecord {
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
  stage: NewMenuProposalStage;
  source: 'gemini_proposal' | 'owner_manual';
  groundedInPosData: boolean;
  sopDispatchStatus: 'not_sent' | 'dispatched' | 'queued_sop_offline' | 'failed';
  sopDispatchMessage: string | null;
  sopDispatchedAt: string | null;
  sopBom: SopBomVerification | null;
  trial: TrialPerformanceSnapshot;
  ownerApproval: OwnerApprovalRecord;
  createdAt: string;
  updatedAt: string;
}

interface NewMenuLabStore {
  version: 1;
  updatedAt: string;
  proposals: NewMenuProposalRecord[];
}

const STORE_FILE = path.resolve(process.cwd(), '.data', 'new-menu-lab.json');

function loadStore(): NewMenuLabStore {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf-8'));
      if (parsed && Array.isArray(parsed.proposals)) {
        return parsed as NewMenuLabStore;
      }
    }
  } catch {
    // Fallback to clean store
  }
  return { version: 1, updatedAt: new Date().toISOString(), proposals: [] };
}

function saveStore(store: NewMenuLabStore): void {
  try {
    const dir = path.dirname(STORE_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    store.updatedAt = new Date().toISOString();
    fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), 'utf-8');
  } catch {
    // Non-fatal in read-only test environments
  }
}

export function listNewMenuProposals(restaurantId: number): NewMenuProposalRecord[] {
  const store = loadStore();
  return store.proposals
    .filter((p) => p.restaurantId === restaurantId)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

export function getNewMenuProposal(restaurantId: number, proposalId: string): NewMenuProposalRecord | null {
  const store = loadStore();
  return store.proposals.find((p) => p.restaurantId === restaurantId && p.id === proposalId) || null;
}

export function createNewMenuProposalRecord(params: {
  restaurantId: number;
  name: string;
  tamilName?: string;
  category?: string;
  conceptSummary: string;
  localDemandRationale?: string;
  suggestedIngredients?: ProposedIngredientLine[];
  proposedSellingPriceInr?: number | null;
  targetFoodCostPct?: number | null;
  source: 'gemini_proposal' | 'owner_manual';
  groundedInPosData: boolean;
}): NewMenuProposalRecord {
  const now = new Date().toISOString();
  const record: NewMenuProposalRecord = {
    id: `nml_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    restaurantId: params.restaurantId,
    name: params.name.trim(),
    tamilName: (params.tamilName || '').trim(),
    category: (params.category || 'Heritage Beverage & Snacks').trim(),
    conceptSummary: params.conceptSummary.trim(),
    localDemandRationale: (params.localDemandRationale || '').trim(),
    suggestedIngredients: Array.isArray(params.suggestedIngredients) ? params.suggestedIngredients : [],
    proposedSellingPriceInr:
      typeof params.proposedSellingPriceInr === 'number' && Number.isFinite(params.proposedSellingPriceInr)
        ? params.proposedSellingPriceInr
        : null,
    targetFoodCostPct:
      typeof params.targetFoodCostPct === 'number' && Number.isFinite(params.targetFoodCostPct)
        ? params.targetFoodCostPct
        : null,
    stage: 'proposed',
    source: params.source,
    groundedInPosData: params.groundedInPosData,
    sopDispatchStatus: 'not_sent',
    sopDispatchMessage: null,
    sopDispatchedAt: null,
    sopBom: null,
    trial: {
      status: 'not_started',
      startedAt: null,
      endedAt: null,
      trialSellingPriceInr: null,
      ordersServed: null,
      revenueInr: null,
      repeatOrderRatePct: null,
      guestFeedbackSummary: null,
    },
    ownerApproval: {
      approved: false,
      approvedAt: null,
      approvedByUid: null,
      approvedByEmail: null,
      approvedSellingPriceInr: null,
      approvalNote: null,
    },
    createdAt: now,
    updatedAt: now,
  };

  const store = loadStore();
  store.proposals.unshift(record);
  saveStore(store);
  return record;
}

/**
 * Uses built-in server-side Gemini to propose new menu items grounded strictly in
 * existing menu items, local reviews/keywords, and in-memory POS telemetry (when available).
 * Never fabricates historical POS sales or BOM costs.
 */
export async function generateGeminiNewMenuProposals(params: {
  restaurantId: number;
  restaurantName: string;
  city: string;
  existingMenuItems: Array<{ name: string; tamilName?: string; category?: string; price?: string }>;
  recentReviewSnippets: string[];
  focusGoal?: string;
}): Promise<{
  ok: boolean;
  proposals: NewMenuProposalRecord[];
  modelUsed: string;
  posDataAvailable: boolean;
  quotaExhausted?: boolean;
  error?: string;
}> {
  const useAIRouter = shouldUseAIRouterForText();
  const apiKey = (process.env.GEMINI_API_KEY || process.env.API_KEY || '').trim();
  const model = (process.env.GEMINI_MODEL || 'gemini-4-hydrogen').trim() || 'gemini-4-hydrogen';
  const posTelemetry = getInMemoryHubTelemetryState(params.restaurantId);
  const posDataAvailable = Boolean(posTelemetry?.latestUpdate);

  if (!useAIRouter && !apiKey) {
    return {
      ok: false,
      proposals: [],
      modelUsed: model,
      posDataAvailable,
      error: 'AIROUTER_API_KEY / GEMINI_API_KEY is not configured on the server. You can still create manual menu proposals below.',
    };
  }

  const menuSummary = params.existingMenuItems
    .slice(0, 30)
    .map((m) => `${m.name}${m.tamilName ? ` (${m.tamilName})` : ''} [${m.category || 'General'} · ${m.price || 'N/A'}]`)
    .join('\n');

  const reviewSummary =
    params.recentReviewSnippets.length > 0
      ? params.recentReviewSnippets.slice(0, 8).join('\n- ')
      : 'No customer review excerpts available yet.';

  const posContext = posDataAvailable
    ? JSON.stringify(posTelemetry?.latestUpdate?.metrics || {}).slice(0, 1200)
    : 'No live POS sales/inventory telemetry has arrived yet. Do NOT invent POS sales or cost figures.';

  const prompt = `You are the Menu Innovation Chef & Profitability Advisor for ${params.restaurantName} in ${params.city}, Tamil Nadu.
Propose 3 distinct, authentic new menu items tailored to Paanagam Café's heritage Tamil beverage & snack identity, maximizing reuse of existing pantry ingredients and local demand.

EXISTING MENU:
${menuSummary || 'No menu items synced yet.'}

RECENT CUSTOMER REVIEW SIGNALS:
- ${reviewSummary}

POS TELEMETRY CONTEXT:
${posContext}

OWNER FOCUS GOAL:
${params.focusGoal || 'High-margin heritage drinks or snacks reusing existing ingredients.'}

STRICT RULES:
1. Do NOT invent historical sales numbers or verified BOM costs (BOM cost is verified later by SOP).
2. Return ONLY valid JSON with key "proposals" (array of 3 objects), each having:
   - "name": string (English name)
   - "tamilName": string (Authentic Tamil name)
   - "category": string
   - "conceptSummary": string (2 concise sentences)
   - "localDemandRationale": string (grounded in menu/reviews/region)
   - "proposedSellingPriceInr": number (realistic INR selling price suggestion for trial)
   - "targetFoodCostPct": number (target food cost % ceiling, e.g., 28)
   - "suggestedIngredients": array of { "name": string, "role": string, "usesExistingInventory": boolean, "estimatedQty": string }`;

  let usedModelLabel = model;
  try {
    let parsed: any;
    if (useAIRouter) {
      const routerRes = await executeAIRouterJson<any>({
        systemPrompt: 'You are a South Indian heritage culinary R&D chef and profitability advisor. Return ONLY valid JSON with key "proposals".',
        userPrompt: prompt,
        temperature: 0.4,
        maxTokens: 1600,
      });
      parsed = routerRes.parsed;
      usedModelLabel = `airouter/${routerRes.model}`;
    } else {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
        } as any,
      });

      const rawText = String(response.text || '').trim();
      const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      parsed = JSON.parse(cleaned);
    }

    const items = Array.isArray(parsed?.proposals) ? parsed.proposals : [];

    const created: NewMenuProposalRecord[] = [];
    for (const item of items.slice(0, 3)) {
      if (!item?.name || !item?.conceptSummary) continue;
      created.push(
        createNewMenuProposalRecord({
          restaurantId: params.restaurantId,
          name: String(item.name),
          tamilName: String(item.tamilName || ''),
          category: String(item.category || 'Heritage Specialty'),
          conceptSummary: String(item.conceptSummary),
          localDemandRationale: String(item.localDemandRationale || ''),
          proposedSellingPriceInr: Number(item.proposedSellingPriceInr) || null,
          targetFoodCostPct: Number(item.targetFoodCostPct) || null,
          suggestedIngredients: Array.isArray(item.suggestedIngredients)
            ? item.suggestedIngredients.slice(0, 12).map((ing: any) => ({
                name: String(ing?.name || 'Ingredient'),
                role: String(ing?.role || 'Core'),
                usesExistingInventory: Boolean(ing?.usesExistingInventory),
                estimatedQty: ing?.estimatedQty ? String(ing.estimatedQty) : undefined,
              }))
            : [],
          source: 'gemini_proposal',
          groundedInPosData: posDataAvailable,
        })
      );
    }

    return {
      ok: created.length > 0,
      proposals: created,
      modelUsed: usedModelLabel,
      posDataAvailable,
      error: created.length === 0 ? 'AI returned no structured menu proposals.' : undefined,
    };
  } catch (err: any) {
    const cleanErr = sanitizeConnectionError(err?.message || err) || 'AI request failed.';
    const quotaExhausted = /429|quota|resource_exhausted|rate limit/i.test(cleanErr);
    return {
      ok: false,
      proposals: [],
      modelUsed: usedModelLabel,
      posDataAvailable,
      quotaExhausted,
      error: quotaExhausted
        ? 'AI provider quota limit reached (HTTP 429). Existing proposals and SOP workflow remain fully available; retry generation after quota resets.'
        : cleanErr,
    };
  }
}

/**
 * Routes a proposed recipe from Intelligence to the SOP application via the signed ecosystem router.
 */
export async function dispatchProposalToSop(params: {
  restaurantId: number;
  proposalId: string;
}): Promise<{ ok: boolean; proposal: NewMenuProposalRecord | null; dispatchMessage: string }> {
  const store = loadStore();
  const idx = store.proposals.findIndex(
    (p) => p.restaurantId === params.restaurantId && p.id === params.proposalId
  );
  if (idx === -1) {
    return { ok: false, proposal: null, dispatchMessage: 'Menu proposal not found.' };
  }
  const proposal = store.proposals[idx];
  const now = new Date().toISOString();

  let sopDispatchStatus: NewMenuProposalRecord['sopDispatchStatus'] = 'queued_sop_offline';
  let dispatchMessage = 'SOP endpoint is currently unconfigured or offline; proposal recorded and queued for SOP BOM verification.';

  try {
    const registry = loadRegistryStore();
    const sopUrl = String(registry.apps.sop?.deploymentUrl || '').trim().replace(/\/+$/, '');
    if (!sopUrl) {
      sopDispatchStatus = 'queued_sop_offline';
      dispatchMessage =
        'Paanagam SOP backend URL is not yet registered in Connectivity → Ecosystem; proposal saved and queued for BOM verification.';
    } else {
      const dispatchPath = '/api/ecosystem/menu-lab/bom-request';
      const payload = {
        eventId: `nml_sop_${proposal.id}_${Date.now()}`,
        workflowAction: 'new_menu_lab_bom_request',
        originApp: 'intelligence',
        timestamp: now,
        proposalId: proposal.id,
        restaurantId: proposal.restaurantId,
        dishName: proposal.name,
        tamilName: proposal.tamilName,
        category: proposal.category,
        suggestedIngredients: proposal.suggestedIngredients,
        targetFoodCostPct: proposal.targetFoodCostPct,
      };
      const signedHeaders = signAppRequest({
        originApp: 'intelligence',
        method: 'POST',
        path: dispatchPath,
        body: payload,
      });

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const resp = await fetch(`${sopUrl}${dispatchPath}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...signedHeaders,
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        if (resp.ok) {
          sopDispatchStatus = 'dispatched';
          dispatchMessage = 'Dispatched to Paanagam SOP via signed HTTPS routing for BOM & yield verification.';
        } else {
          sopDispatchStatus = 'queued_sop_offline';
          dispatchMessage = `Paanagam SOP returned HTTP ${resp.status}; proposal saved locally and queued for BOM verification.`;
        }
      } finally {
        clearTimeout(timer);
      }
    }
  } catch (err: any) {
    sopDispatchStatus = 'queued_sop_offline';
    dispatchMessage =
      sanitizeConnectionError(err?.message || err) ||
      'Paanagam SOP backend unreachable; proposal saved locally and queued for BOM verification.';
  }

  const updated: NewMenuProposalRecord = {
    ...proposal,
    stage: proposal.stage === 'proposed' ? 'sent_to_sop' : proposal.stage,
    sopDispatchStatus,
    sopDispatchMessage: dispatchMessage,
    sopDispatchedAt: now,
    updatedAt: now,
  };
  store.proposals[idx] = updated;
  saveStore(store);

  return { ok: sopDispatchStatus === 'dispatched', proposal: updated, dispatchMessage };
}

/**
 * Records verified BOM & yield metrics returned by SOP (no fabricated costs).
 */
export function recordSopBomVerification(params: {
  restaurantId: number;
  proposalId: string;
  sopReferenceId?: string | null;
  batchYieldPortions: number;
  verifiedUnitCostInr: number;
  prepTimeMinutes?: number | null;
  sopNotes?: string | null;
}): NewMenuProposalRecord | null {
  const store = loadStore();
  const idx = store.proposals.findIndex(
    (p) => p.restaurantId === params.restaurantId && p.id === params.proposalId
  );
  if (idx === -1) return null;

  const now = new Date().toISOString();
  const proposal = store.proposals[idx];
  const updated: NewMenuProposalRecord = {
    ...proposal,
    stage: proposal.stage === 'proposed' || proposal.stage === 'sent_to_sop' ? 'bom_verified' : proposal.stage,
    sopBom: {
      verified: true,
      verifiedAt: now,
      sopReferenceId: params.sopReferenceId ? String(params.sopReferenceId).trim() : null,
      batchYieldPortions: Number(params.batchYieldPortions),
      verifiedUnitCostInr: Number(params.verifiedUnitCostInr),
      prepTimeMinutes:
        typeof params.prepTimeMinutes === 'number' && Number.isFinite(params.prepTimeMinutes)
          ? params.prepTimeMinutes
          : null,
      sopNotes: params.sopNotes ? String(params.sopNotes).trim() : null,
    },
    updatedAt: now,
  };
  store.proposals[idx] = updated;
  saveStore(store);
  return updated;
}

/**
 * Updates trial menu performance metrics (grounded in real trial observations).
 */
export function updateTrialPerformance(params: {
  restaurantId: number;
  proposalId: string;
  status: 'not_started' | 'active_trial' | 'completed';
  trialSellingPriceInr?: number | null;
  ordersServed?: number | null;
  revenueInr?: number | null;
  repeatOrderRatePct?: number | null;
  guestFeedbackSummary?: string | null;
}): NewMenuProposalRecord | null {
  const store = loadStore();
  const idx = store.proposals.findIndex(
    (p) => p.restaurantId === params.restaurantId && p.id === params.proposalId
  );
  if (idx === -1) return null;

  const now = new Date().toISOString();
  const proposal = store.proposals[idx];
  const prevTrial = proposal.trial;

  const updated: NewMenuProposalRecord = {
    ...proposal,
    stage:
      params.status === 'active_trial' && !proposal.ownerApproval.approved
        ? 'in_trial'
        : proposal.stage,
    trial: {
      status: params.status,
      startedAt:
        params.status === 'active_trial' && !prevTrial.startedAt ? now : prevTrial.startedAt,
      endedAt: params.status === 'completed' ? now : prevTrial.endedAt,
      trialSellingPriceInr:
        params.trialSellingPriceInr !== undefined ? params.trialSellingPriceInr : prevTrial.trialSellingPriceInr,
      ordersServed: params.ordersServed !== undefined ? params.ordersServed : prevTrial.ordersServed,
      revenueInr: params.revenueInr !== undefined ? params.revenueInr : prevTrial.revenueInr,
      repeatOrderRatePct:
        params.repeatOrderRatePct !== undefined ? params.repeatOrderRatePct : prevTrial.repeatOrderRatePct,
      guestFeedbackSummary:
        params.guestFeedbackSummary !== undefined ? params.guestFeedbackSummary : prevTrial.guestFeedbackSummary,
    },
    updatedAt: now,
  };

  store.proposals[idx] = updated;
  saveStore(store);
  return updated;
}

/**
 * Explicit Owner Approval Gate: mandatory before any menu publish or selling price change.
 */
export function approveProposalForPublish(params: {
  restaurantId: number;
  proposalId: string;
  actorRole: string;
  actorUid: string;
  actorEmail: string;
  ownerConfirmed: boolean;
  approvedSellingPriceInr: number;
  approvalNote?: string | null;
}): { ok: boolean; statusCode: number; error?: string; proposal?: NewMenuProposalRecord } {
  if (params.actorRole !== 'owner') {
    return {
      ok: false,
      statusCode: 403,
      error: 'Only the workspace Owner can approve a new menu item or selling price change.',
    };
  }
  if (!params.ownerConfirmed) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Explicit owner confirmation checkbox is required before approving any menu item or price.',
    };
  }
  if (!Number.isFinite(params.approvedSellingPriceInr) || params.approvedSellingPriceInr <= 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'A valid positive approved selling price (INR) is required.',
    };
  }

  const store = loadStore();
  const idx = store.proposals.findIndex(
    (p) => p.restaurantId === params.restaurantId && p.id === params.proposalId
  );
  if (idx === -1) {
    return { ok: false, statusCode: 404, error: 'Menu proposal not found.' };
  }

  const now = new Date().toISOString();
  const proposal = store.proposals[idx];
  const updated: NewMenuProposalRecord = {
    ...proposal,
    stage: 'owner_approved',
    proposedSellingPriceInr: params.approvedSellingPriceInr,
    ownerApproval: {
      approved: true,
      approvedAt: now,
      approvedByUid: params.actorUid,
      approvedByEmail: params.actorEmail,
      approvedSellingPriceInr: params.approvedSellingPriceInr,
      approvalNote: params.approvalNote ? String(params.approvalNote).trim() : null,
    },
    updatedAt: now,
  };

  store.proposals[idx] = updated;
  saveStore(store);
  return { ok: true, statusCode: 200, proposal: updated };
}

/**
 * Enforces owner approval before marking a proposal published to the menu.
 */
export function assertProposalOwnerApprovedForPublish(
  proposal: NewMenuProposalRecord | null,
  actorRole: string
): { allowed: boolean; statusCode: number; error?: string } {
  if (!proposal) {
    return { allowed: false, statusCode: 404, error: 'Menu proposal not found.' };
  }
  if (actorRole !== 'owner') {
    return {
      allowed: false,
      statusCode: 403,
      error: 'Owner role required to publish approved menu items.',
    };
  }
  if (!proposal.ownerApproval?.approved || !proposal.ownerApproval.approvedAt) {
    return {
      allowed: false,
      statusCode: 403,
      error: 'Explicit owner approval is required before publishing any new menu item or changing selling prices.',
    };
  }
  return { allowed: true, statusCode: 200 };
}

export function markProposalPublished(restaurantId: number, proposalId: string): NewMenuProposalRecord | null {
  const store = loadStore();
  const idx = store.proposals.findIndex(
    (p) => p.restaurantId === restaurantId && p.id === proposalId
  );
  if (idx === -1) return null;
  const now = new Date().toISOString();
  const updated: NewMenuProposalRecord = {
    ...store.proposals[idx],
    stage: 'published',
    updatedAt: now,
  };
  store.proposals[idx] = updated;
  saveStore(store);
  return updated;
}
