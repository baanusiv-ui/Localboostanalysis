import React, { useEffect, useMemo, useState } from 'react';
import {
  apiRequest,
  type AssetItem,
  type ComplianceValidationReport,
  type ContentStudioWorkspaceResponse,
  type DailyCampaignObjective,
  type DailyCampaignRecommendationRecord,
  type WorkspaceData,
} from '../../lib/api';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Eye,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  PenTool,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Shuffle,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { ComplianceValidatorPanel } from '../ComplianceValidatorPanel';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

const OBJECTIVES: DailyCampaignObjective[] = [
  'Increase footfall',
  'Promote best-selling items',
  'Promote under-marketed items',
  'Introduce menu items',
  'Increase repeat visits',
  'Improve customer engagement',
  'Promote combos',
  'Improve awareness',
  'Encourage customer feedback',
  'Promote seasonal offers',
];

const VISUAL_PRESETS = [
  'Product-focused food visual',
  'Restaurant lifestyle scene',
  'Promotional poster concept',
  'Menu photography concept',
];

const VIDEO_TYPES = [
  'Short-form Reels',
  'Product promotion',
  'Food preparation visuals',
  'Customer experience storytelling',
  'Promotional script',
];

const LIFECYCLE_STEPS = [
  'Draft',
  'AI Analysis Complete',
  'Content Generated',
  'Awaiting Approval',
  'Approved',
  'Scheduled',
  'Published',
];

export function DailyRandomCampaignSection({
  studio,
  activeCampaign,
  userRole,
  busy,
  preselectedMenuItemId,
  onSaveCooldown,
  onGenerateDailyCampaign,
  onNavigateTab,
}: {
  studio: ContentStudioWorkspaceResponse;
  activeCampaign: DailyCampaignRecommendationRecord | null;
  userRole: 'owner' | 'manager' | 'operator';
  busy: boolean;
  preselectedMenuItemId: number | null;
  onSaveCooldown: (days: number) => Promise<void>;
  onGenerateDailyCampaign: (params: {
    cooldownDays: number;
    menuItemId: number | null;
    objective: string | null;
    offerDetails: string;
    captionProvider?: 'auto' | 'openrouter' | 'gemini' | 'openai';
    autoGeneratePoyoImage?: boolean;
    poyoSelectionMode?: 'automatic' | 'manual';
    poyoModelFamily?: 'nano_banana' | 'flux' | null;
  }) => Promise<void>;
  onNavigateTab: (tabId: string) => void;
}) {
  const canConfigure = userRole === 'owner' || userRole === 'manager';
  const [cooldownDays, setCooldownDays] = useState(studio.cooldownDays || 7);
  const [selectedObjective, setSelectedObjective] = useState<string>('');
  const [selectedMenuItemId, setSelectedMenuItemId] = useState<string>(
    preselectedMenuItemId ? String(preselectedMenuItemId) : ''
  );
  const [offerDetails, setOfferDetails] = useState('');
  const [captionProvider, setCaptionProvider] = useState<'auto' | 'openrouter' | 'gemini' | 'openai'>('auto');
  const [autoGeneratePoyoImage, setAutoGeneratePoyoImage] = useState<boolean>(
    Boolean(studio.poyoImageIntelligence?.configured)
  );
  const [poyoModelChoice, setPoyoModelChoice] = useState<'automatic' | 'nano_banana' | 'flux'>(
    'automatic'
  );

  useEffect(() => {
    setCooldownDays(studio.cooldownDays || 7);
  }, [studio.cooldownDays]);

  useEffect(() => {
    if (preselectedMenuItemId) {
      setSelectedMenuItemId(String(preselectedMenuItemId));
    }
  }, [preselectedMenuItemId]);

  const availableItems = studio.menuIntelligence.items.filter((i) => i.isAvailable);

  const buildGenerateParams = (overrideRandom = false) => ({
    cooldownDays,
    menuItemId: !overrideRandom && selectedMenuItemId ? Number(selectedMenuItemId) : null,
    objective: !overrideRandom && selectedObjective ? selectedObjective : null,
    offerDetails: offerDetails.trim(),
    captionProvider,
    autoGeneratePoyoImage,
    poyoSelectionMode: (poyoModelChoice === 'automatic' ? 'automatic' : 'manual') as
      | 'automatic'
      | 'manual',
    poyoModelFamily:
      poyoModelChoice === 'automatic'
        ? null
        : (poyoModelChoice as 'nano_banana' | 'flux'),
  });

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Shuffle className="w-4 h-4 text-blue-700" />
              <span>Daily Random Campaign Engine (Gemini/GPT Copy + PoYo Image Intelligence)</span>
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Rotates across 10 non-repeating angles, generates ONE punchy Tamil-first caption + English translation, synthesizes a photorealistic image prompt, and connects to PoYo (Nano Banana / FLUX).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={60}
              disabled={!canConfigure || busy}
              value={cooldownDays}
              onChange={(e) => setCooldownDays(Number(e.target.value))}
              className="w-16 px-2 py-1.5 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
            />
            <button
              type="button"
              disabled={!canConfigure || busy}
              onClick={() => onSaveCooldown(cooldownDays)}
              className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              Save Cooldown (Days)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block text-[11px] font-medium text-slate-700 mb-1">
              Campaign Objective (Default: Weighted Random Rotation)
            </label>
            <select
              value={selectedObjective}
              onChange={(e) => setSelectedObjective(e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
            >
              <option value="">Weighted Random Objective (Recommended)</option>
              {OBJECTIVES.map((obj) => (
                <option key={obj} value={obj}>
                  {obj}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-700 mb-1">
              Menu Item Override (Unavailable items excluded)
            </label>
            <select
              value={selectedMenuItemId}
              onChange={(e) => setSelectedMenuItemId(e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
            >
              <option value="">Weighted Smart Dish Selection (Anti-Repetition)</option>
              {availableItems.map((item) => (
                <option key={item.menuItemId} value={String(item.menuItemId)}>
                  {item.name} ({item.priceDisplay}){item.inCooldown ? ' · [In Cooldown]' : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-700 mb-1">
              Owner-Verified Offer Details (Leave blank for zero-discount storytelling)
            </label>
            <input
              type="text"
              placeholder="e.g., Complimentary filter coffee with mini tiffin 4–6 PM"
              value={offerDetails}
              onChange={(e) => setOfferDetails(e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md"
            />
          </div>
        </div>

        {/* Hybrid AI Provider & PoYo Model Controls */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs pt-2 border-t border-slate-100">
          <div>
            <label className="block text-[11px] font-medium text-slate-700 mb-1">
              Caption Intelligence Provider (Built-in Gemini)
            </label>
            <select
              value={captionProvider === 'openrouter' || captionProvider === 'openai' ? 'gemini' : captionProvider}
              onChange={(e) =>
                setCaptionProvider(e.target.value as 'auto' | 'gemini')
              }
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
            >
              <option value="auto">Automatic (Built-in Gemini Primary)</option>
              <option value="gemini">Google Gemini Direct</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-700 mb-1">
              PoYo Image Model Selection (Nano Banana / FLUX)
            </label>
            <select
              value={poyoModelChoice}
              onChange={(e) =>
                setPoyoModelChoice(e.target.value as 'automatic' | 'nano_banana' | 'flux')
              }
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white font-mono"
            >
              <option value="automatic">Mode A: Automatic Random (Nano Banana or FLUX)</option>
              <option value="nano_banana">Mode B: Manual — Nano Banana (nano-banana)</option>
              <option value="flux">Mode B: Manual — FLUX (flux-3-klein)</option>
            </select>
          </div>

          <div className="flex items-end pb-1">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={autoGeneratePoyoImage}
                onChange={(e) => setAutoGeneratePoyoImage(e.target.checked)}
                className="rounded border-slate-300 text-blue-700"
              />
              <span>
                Auto-submit PoYo Image Task on campaign creation{' '}
                <span className="font-mono text-[11px] text-slate-500">
                  ({studio.poyoImageIntelligence?.configured ? 'POYO_API_KEY Ready' : 'Requires POYO_API_KEY'})
                </span>
              </span>
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            disabled={busy || availableItems.length === 0}
            onClick={() => onGenerateDailyCampaign(buildGenerateParams(false))}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{busy ? 'Generating Campaign...' : "Generate Today's Campaign"}</span>
          </button>

          {activeCampaign && (
            <button
              type="button"
              disabled={busy || availableItems.length === 0}
              onClick={() => onGenerateDailyCampaign(buildGenerateParams(true))}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              <span>Generate Another Random Campaign</span>
            </button>
          )}
        </div>
      </div>

      {/* 17-Field Campaign Output Card */}
      {!activeCampaign ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center space-y-2">
          <p className="text-sm font-medium text-slate-900">No Daily Campaign Generated Yet</p>
          <p className="text-xs text-slate-500 max-w-lg mx-auto">
            Click &ldquo;Generate Today&apos;s Campaign&rdquo; to select an available menu item using weighted business intelligence and produce a complete Tamil-first + English-second campaign package.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <p className="text-[11px] font-mono uppercase text-blue-700">
                {activeCampaign.campaignDate} · Status: {activeCampaign.status} (v{activeCampaign.version})
              </p>
              <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                {activeCampaign.headline}
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Featured Dish: <strong>{activeCampaign.selectedMenuItemName}</strong>
                {activeCampaign.selectedMenuItemTamilName
                  ? ` (${activeCampaign.selectedMenuItemTamilName})`
                  : ''}{' '}
                · <span className="font-mono">{activeCampaign.selectedMenuItemPrice}</span>
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigateTab('strategy')}
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                Strategy →
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('caption_studio')}
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                Edit Captions →
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('approval_publish')}
                className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
              >
                Approval &amp; Publish →
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <div className="border border-slate-200 rounded-md p-3">
              <p className="text-[11px] text-slate-500">Objective &amp; Target Segment</p>
              <p className="font-semibold text-slate-900 mt-0.5">{activeCampaign.objective}</p>
              <p className="text-slate-600 mt-0.5">Segment: {activeCampaign.targetSegment}</p>
            </div>
            <div className="border border-slate-200 rounded-md p-3">
              <p className="text-[11px] text-slate-500">Why Dish Was Selected</p>
              <p className="text-slate-800 mt-0.5">{activeCampaign.selectionReason}</p>
            </div>
            <div className="border border-slate-200 rounded-md p-3">
              <p className="text-[11px] text-slate-500">Customer Insight &amp; Opportunity</p>
              <p className="text-slate-800 mt-0.5">{activeCampaign.customerInsight}</p>
              <p className="text-[11px] text-slate-500 mt-1">{activeCampaign.painPointOrOpportunity}</p>
            </div>
            <div className="border border-slate-200 rounded-md p-3">
              <p className="text-[11px] text-slate-500">Marketing Angle &amp; Visual Style</p>
              <p className="font-medium text-slate-900 mt-0.5">{activeCampaign.marketingAngle}</p>
              <p className="text-[11px] text-slate-600 mt-0.5">Visual: {activeCampaign.visualStyle}</p>
            </div>
            <div className="border border-slate-200 rounded-md p-3">
              <p className="text-[11px] text-slate-500">Call to Action &amp; Offer</p>
              <p className="font-medium text-slate-900 mt-0.5">{activeCampaign.cta}</p>
              <p className="text-[11px] text-slate-600 mt-0.5">
                Offer: {activeCampaign.offerDetails || 'None (Authentic culinary storytelling)'}
              </p>
            </div>
            <div className="border border-slate-200 rounded-md p-3">
              <p className="text-[11px] text-slate-500">Recommended Channels &amp; Hybrid AI Telemetry</p>
              <p className="font-medium text-slate-900 mt-0.5">
                {activeCampaign.recommendedChannels.join(', ')}
              </p>
              <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                Caption: {activeCampaign.provider}/{activeCampaign.model}
                {activeCampaign.fallbackUsed ? ' [FALLBACK]' : ''} · Anti-Deception:{' '}
                {activeCampaign.antiDeceptionPassed ? 'PASSED' : 'FLAGGED'}
              </p>
              {activeCampaign.poyoImageMeta && (
                <p className="text-[11px] font-mono text-blue-700 mt-0.5">
                  PoYo Image: {activeCampaign.poyoImageMeta.modelDisplayName} (
                  {activeCampaign.poyoImageMeta.modelId}) · {activeCampaign.poyoImageMeta.selectionMode} ·{' '}
                  {activeCampaign.poyoImageMeta.status}
                </p>
              )}
            </div>
          </div>

          {/* Primary Tamil Caption First + Secondary English Caption Second */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="border border-blue-200 bg-blue-50/30 rounded-md p-4 space-y-1.5">
              <p className="text-[11px] font-semibold text-blue-900">
                1. தமிழ் பதிவுரை (Primary Tamil Caption — First)
              </p>
              <p className="text-xs text-slate-900 whitespace-pre-line leading-relaxed">
                {activeCampaign.tamilCaption}
              </p>
            </div>
            <div className="border border-slate-200 rounded-md p-4 space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-700">
                2. English Caption (Secondary — Second)
              </p>
              <p className="text-xs text-slate-800 whitespace-pre-line leading-relaxed">
                {activeCampaign.englishCaption}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="border border-slate-200 rounded-md p-3 space-y-1">
              <p className="text-[11px] font-semibold text-slate-700">AI Image Generation Prompt</p>
              <p className="text-slate-600 font-mono text-[11px]">{activeCampaign.imagePrompt}</p>
            </div>
            <div className="border border-slate-200 rounded-md p-3 space-y-1">
              <p className="text-[11px] font-semibold text-slate-700">Short-Form Video Prompt &amp; Hashtags</p>
              <p className="text-slate-600 font-mono text-[11px]">{activeCampaign.videoPrompt}</p>
              <p className="text-blue-700 pt-1">{activeCampaign.hashtags.join(' ')}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function CampaignStrategySection({
  activeCampaign,
  busy,
  onGenerateStrategy,
}: {
  activeCampaign: DailyCampaignRecommendationRecord | null;
  busy: boolean;
  onGenerateStrategy: (campaignId: number) => Promise<void>;
}) {
  if (!activeCampaign) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
        Generate or select a campaign in Step 5 (Daily Random Campaign) first to build its multi-channel strategy.
      </div>
    );
  }

  const plan = activeCampaign.strategyPlan;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Layers className="w-4 h-4 text-blue-700" />
            <span>Campaign Strategy Planner — {activeCampaign.selectedMenuItemName}</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Defines positioning, messaging pillars, channel-specific formats, posting windows, operational guardrails, and KPI targets.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => onGenerateStrategy(activeCampaign.id)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{busy ? 'Building Strategy...' : 'Generate Multi-Channel Strategy'}</span>
        </button>
      </div>

      {!plan ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
          Click &ldquo;Generate Multi-Channel Strategy&rdquo; to create a structured channel &amp; operational strategy for this campaign.
        </div>
      ) : (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">{plan.strategyTitle}</h3>
            <p className="text-xs text-slate-700">{plan.positioningStatement}</p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-xs font-semibold text-slate-900">Channel Execution Plan</h3>
            <ResponsiveTableContainer>
              <table className="w-full text-left text-xs">
                <thead className="text-[11px] text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Channel</th>
                    <th className="py-2 pr-3 font-medium">Format</th>
                    <th className="py-2 pr-3 font-medium">Posting Window</th>
                    <th className="py-2 font-medium">Strategic Rationale</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(plan.channelPlan || []).map((row, idx) => (
                    <tr key={idx}>
                      <td className="py-2.5 pr-3 font-semibold text-slate-900">{row.channel}</td>
                      <td className="py-2.5 pr-3 text-slate-700">{row.format}</td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-600">{row.postingWindow}</td>
                      <td className="py-2.5 text-slate-600">{row.rationale}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1.5">
              <p className="font-semibold text-slate-900">Messaging Pillars</p>
              <ul className="list-disc pl-4 space-y-1 text-slate-700">
                {(plan.messagingPillars || []).map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1.5">
              <p className="font-semibold text-slate-900">Operational &amp; Anti-Deception Guardrails</p>
              <ul className="list-disc pl-4 space-y-1 text-slate-700">
                {(plan.operationalGuardrails || []).map((g, i) => (
                  <li key={i}>{g}</li>
                ))}
              </ul>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1.5">
              <p className="font-semibold text-slate-900">Target KPIs</p>
              <ul className="list-disc pl-4 space-y-1 text-slate-700">
                {(plan.kpiTargets || []).map((k, i) => (
                  <li key={i}>{k}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function AiCaptionStudioSection({
  studio,
  activeCampaign,
  busy,
  onGenerateChannelCaption,
  onSaveCampaignDraft,
}: {
  studio: ContentStudioWorkspaceResponse;
  activeCampaign: DailyCampaignRecommendationRecord | null;
  busy: boolean;
  onGenerateChannelCaption: (params: {
    menuItemId: number;
    channel: string;
    objective: string;
    tone: string;
    offerDetails: string;
    captionProvider?: 'auto' | 'openrouter' | 'gemini' | 'openai';
    includeAlternatives?: boolean;
  }) => Promise<{
    headline: string;
    tamilCaption: string;
    englishCaption: string;
    hashtags: string[];
    cta: string;
    imagePrompt: string;
    alternatives?: Array<{ headline: string; tamilCaption: string; englishCaption: string }>;
    requestedProvider?: string;
    provider?: string;
    model?: string;
    fallbackUsed?: boolean;
  } | null>;
  onSaveCampaignDraft: (
    campaignId: number,
    patch: {
      headline: string;
      tamilCaption: string;
      englishCaption: string;
      hashtags: string[];
      cta: string;
      offerDetails: string;
      imagePrompt?: string;
    }
  ) => Promise<void>;
}) {
  const availableItems = studio.menuIntelligence.items.filter((i) => i.isAvailable);
  const [channel, setChannel] = useState('Instagram');
  const [menuItemId, setMenuItemId] = useState<number>(
    activeCampaign?.selectedMenuItemId || availableItems[0]?.menuItemId || 0
  );
  const [objective, setObjective] = useState<string>(
    activeCampaign?.objective || 'Increase footfall'
  );
  const [tone, setTone] = useState('Warm South Indian Hospitality');
  const [captionProvider, setCaptionProvider] = useState<'auto' | 'openrouter' | 'gemini' | 'openai'>('auto');
  const [includeAlternatives, setIncludeAlternatives] = useState(false);
  const [alternatives, setAlternatives] = useState<
    Array<{ headline: string; tamilCaption: string; englishCaption: string }>
  >([]);
  const [lastProviderBadge, setLastProviderBadge] = useState<string | null>(null);

  const [headline, setHeadline] = useState(activeCampaign?.headline || '');
  const [tamilCaption, setTamilCaption] = useState(activeCampaign?.tamilCaption || '');
  const [englishCaption, setEnglishCaption] = useState(activeCampaign?.englishCaption || '');
  const [hashtags, setHashtags] = useState((activeCampaign?.hashtags || []).join(' '));
  const [cta, setCta] = useState(activeCampaign?.cta || '');
  const [offerDetails, setOfferDetails] = useState(activeCampaign?.offerDetails || '');
  const [imagePrompt, setImagePrompt] = useState(activeCampaign?.imagePrompt || '');

  useEffect(() => {
    if (activeCampaign) {
      setMenuItemId(activeCampaign.selectedMenuItemId);
      setObjective(activeCampaign.objective);
      setHeadline(activeCampaign.headline);
      setTamilCaption(activeCampaign.tamilCaption);
      setEnglishCaption(activeCampaign.englishCaption);
      setHashtags((activeCampaign.hashtags || []).join(' '));
      setCta(activeCampaign.cta);
      setOfferDetails(activeCampaign.offerDetails || '');
      setImagePrompt(activeCampaign.imagePrompt || '');
    }
  }, [activeCampaign?.id, activeCampaign?.version]);

  const handleRegenerate = async () => {
    if (!menuItemId) return;
    const res = await onGenerateChannelCaption({
      menuItemId,
      channel,
      objective,
      tone,
      offerDetails,
      captionProvider,
      includeAlternatives,
    });
    if (res) {
      setHeadline(res.headline);
      setTamilCaption(res.tamilCaption);
      setEnglishCaption(res.englishCaption);
      setHashtags((res.hashtags || []).join(' '));
      setCta(res.cta);
      if (res.imagePrompt) {
        setImagePrompt(res.imagePrompt);
      }
      setAlternatives(Array.isArray(res.alternatives) ? res.alternatives : []);
      if (res.provider) {
        setLastProviderBadge(
          `${res.provider.toUpperCase()} (${res.model || ''})${
            res.fallbackUsed ? ' · Fallback Used' : ''
          }`
        );
      }
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <PenTool className="w-4 h-4 text-blue-700" />
              <span>Built-in AI Engine: Google Gemini</span>
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Generates ONE punchy primary caption per campaign by default (1 headline, 1 Tamil-first caption, 1 CTA, local hashtags, 1 English translation) and auto-synthesizes the corresponding image prompt.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {lastProviderBadge && (
              <span className="px-2.5 py-1 text-[11px] font-mono bg-slate-100 text-slate-700 rounded border border-slate-200">
                {lastProviderBadge}
              </span>
            )}
            <button
              type="button"
              disabled={busy || !menuItemId}
              onClick={handleRegenerate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{busy ? 'Generating Copy...' : `Generate ${channel} Caption`}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div>
            <label className="block text-[11px] font-medium text-slate-700 mb-1">Channel</label>
            <select
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
            >
              <option value="Instagram">Instagram</option>
              <option value="Facebook">Facebook</option>
              <option value="WhatsApp">WhatsApp</option>
              <option value="Google Business">Google Business</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-700 mb-1">Menu Item</label>
            <select
              value={menuItemId}
              onChange={(e) => setMenuItemId(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
            >
              {availableItems.map((it) => (
                <option key={it.menuItemId} value={it.menuItemId}>
                  {it.name} ({it.priceDisplay})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-700 mb-1">Objective</label>
            <select
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
            >
              {OBJECTIVES.map((obj) => (
                <option key={obj} value={obj}>
                  {obj}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-700 mb-1">
              AI Caption Provider
            </label>
            <select
              value={captionProvider === 'openrouter' ? 'gemini' : captionProvider}
              onChange={(e) =>
                setCaptionProvider(e.target.value as 'auto' | 'openrouter' | 'gemini' | 'openai')
              }
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
            >
              <option value="gemini">Built-in Google Gemini (Recommended)</option>
              <option value="auto">Automatic (Built-in Gemini)</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-700 mb-1">Brand Tone</label>
            <input
              type="text"
              value={tone}
              onChange={(e) => setTone(e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md"
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-1 text-xs">
          <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={includeAlternatives}
              onChange={(e) => setIncludeAlternatives(e.target.checked)}
              className="rounded border-slate-300 text-blue-700"
            />
            <span>
              Explicitly request alternative caption hooks (unchecked = strictly ONE primary caption)
            </span>
          </label>
        </div>

        <div className="space-y-3 pt-2 text-xs">
          <div>
            <label className="block text-[11px] font-medium text-slate-700 mb-1">
              1. Opening Hook / Headline
            </label>
            <input
              type="text"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              className="w-full px-3 py-1.5 border border-slate-300 rounded-md font-medium"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-semibold text-blue-900 mb-1">
                2. தமிழ் பதிவுரை (Primary Tamil Caption — First)
              </label>
              <textarea
                rows={5}
                value={tamilCaption}
                onChange={(e) => setTamilCaption(e.target.value)}
                className="w-full px-3 py-2 border border-blue-300 rounded-md leading-relaxed"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                5. English Translation (Secondary — Second)
              </label>
              <textarea
                rows={5}
                value={englishCaption}
                onChange={(e) => setEnglishCaption(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-md leading-relaxed"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">
                3. Clear Call to Action (CTA)
              </label>
              <input
                type="text"
                value={cta}
                onChange={(e) => setCta(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">
                Approved Offer Details
              </label>
              <input
                type="text"
                value={offerDetails}
                onChange={(e) => setOfferDetails(e.target.value)}
                placeholder="Blank = no discount claims allowed"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">
                4. Relevant Local Hashtags
              </label>
              <input
                type="text"
                value={hashtags}
                onChange={(e) => setHashtags(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-blue-700"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-700 mb-1">
              Auto-Generated PoYo Photorealistic Image Prompt (Zero Text Overlay)
            </label>
            <textarea
              rows={2}
              value={imagePrompt}
              onChange={(e) => setImagePrompt(e.target.value)}
              className="w-full px-3 py-1.5 border border-slate-300 rounded-md font-mono text-[11px] text-slate-700"
            />
          </div>

          {alternatives.length > 0 && (
            <div className="border border-slate-200 rounded-md p-3 bg-slate-50 space-y-2">
              <p className="text-[11px] font-semibold text-slate-800">
                Explicitly Requested Alternative Captions ({alternatives.length})
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {alternatives.map((alt, idx) => (
                  <div key={idx} className="bg-white border border-slate-200 rounded p-2.5 space-y-1">
                    <p className="font-semibold text-slate-900">{alt.headline}</p>
                    <p className="text-slate-800 line-clamp-2">{alt.tamilCaption}</p>
                    <p className="text-slate-600 line-clamp-2">{alt.englishCaption}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setHeadline(alt.headline);
                        setTamilCaption(alt.tamilCaption);
                        setEnglishCaption(alt.englishCaption);
                      }}
                      className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer pt-1"
                    >
                      Use This Alternative →
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeCampaign && (
            <div className="flex items-center justify-between pt-3 border-t border-slate-100">
              <p className="text-[11px] text-slate-500">
                {activeCampaign.status === 'Approved'
                  ? 'Note: Saving edits will increment version and reset status so Owner re-approves.'
                  : `Editing Campaign #${activeCampaign.id} (v${activeCampaign.version})`}
              </p>
              <button
                type="button"
                disabled={busy || activeCampaign.status === 'Published'}
                onClick={() =>
                  onSaveCampaignDraft(activeCampaign.id, {
                    headline,
                    tamilCaption,
                    englishCaption,
                    hashtags: hashtags
                      .split(/\s+/)
                      .map((h) => h.trim())
                      .filter(Boolean),
                    cta,
                    offerDetails,
                    imagePrompt,
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Captions &amp; Image Prompt to Campaign</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function ImageGenerationSection({
  studio,
  activeCampaign,
  assets,
  busy,
  onGenerateImage,
  onCheckPoyoStatus,
}: {
  studio?: ContentStudioWorkspaceResponse;
  activeCampaign: DailyCampaignRecommendationRecord | null;
  assets: AssetItem[];
  busy: boolean;
  onGenerateImage: (params: {
    dailyCampaignId: number | null;
    visualPreset: string;
    prompt: string;
    aspectRatio: '1:1' | '16:9' | '9:16' | '3:2' | '2:3' | '4:3' | '3:4' | 'auto';
    imageProvider?: 'openrouter' | 'poyo' | 'gemini';
    imageModel?: string;
    quality?: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
    outputFormat?: 'png' | 'jpeg' | 'webp' | 'gif';
    referenceImages?: string[];
    selectionMode?: 'automatic' | 'manual' | 'regenerate';
    preferredModelFamily?: 'nano_banana' | 'flux' | null;
    previousModelFamily?: 'nano_banana' | 'flux' | null;
    switchModelOnRegenerate?: boolean;
  }) => Promise<void>;
  onCheckPoyoStatus?: (assetId: number, dailyCampaignId: number | null) => Promise<void>;
}) {
  const [imageEngine, setImageEngine] = useState<'openrouter' | 'poyo' | 'gemini'>('gemini');
  const [visualPreset, setVisualPreset] = useState(VISUAL_PRESETS[0]);
  const [aspectRatio, setAspectRatio] = useState<
    '1:1' | '16:9' | '9:16' | '3:2' | '2:3' | '4:3' | '3:4' | 'auto'
  >('1:1');
  const [sunburstQuality, setSunburstQuality] = useState<'low' | 'medium' | 'high' | 'xhigh' | 'max'>('high');
  const [sunburstFormat, setSunburstFormat] = useState<'png' | 'jpeg' | 'webp' | 'gif'>('png');
  const [referenceImages, setReferenceImages] = useState<string[]>([]);
  const [selectionMode, setSelectionMode] = useState<'automatic' | 'manual'>('automatic');
  const [manualModelFamily, setManualModelFamily] = useState<'nano_banana' | 'flux'>('nano_banana');
  const [prompt, setPrompt] = useState(
    activeCampaign?.imagePrompt ||
      'Authentic South Indian dish served fresh on banana leaf, warm natural daylight, editorial food photography, zero text overlay'
  );
  const [brokenIds, setBrokenIds] = useState<Record<number, boolean>>({});

  useEffect(() => {
    if (activeCampaign?.imagePrompt) {
      setPrompt(activeCampaign.imagePrompt);
    }
  }, [activeCampaign?.id, activeCampaign?.imagePrompt]);

  const imageAssets = assets.filter((a) => a.type === 'image');
  const poyoInfo = studio?.poyoImageIntelligence;
  const currentModelFamily: 'nano_banana' | 'flux' =
    activeCampaign?.poyoImageMeta?.modelFamily ||
    (imageAssets[0]?.modelFamily === 'flux' ? 'flux' : 'nano_banana');

  const handleUploadReferenceFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:image/')) {
        setImageEngine('openrouter');
        setReferenceImages((prev) => Array.from(new Set([...prev, reader.result as string])).slice(0, 4));
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Live UI status polling fallback for any in-flight PoYo task
  useEffect(() => {
    if (!onCheckPoyoStatus || busy) return;
    const pendingAsset = imageAssets.find(
      (a) =>
        a.poyoTaskId &&
        (a.generationStatus === 'processing' ||
          a.generationStatus === 'not_started' ||
          a.generationStatus === 'submitting')
    );
    if (!pendingAsset) return;

    const timer = setTimeout(() => {
      onCheckPoyoStatus(pendingAsset.id, activeCampaign?.id ?? null);
    }, 3500);
    return () => clearTimeout(timer);
  }, [imageAssets, busy, activeCampaign?.id]);

  return (
    <div className="space-y-6">
      {/* Unified Image Provider Architecture Banner */}
      <div className="bg-[#3B261C] text-[#FFF8E7] rounded-lg p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">
              Paanagam Intelligence Image Studio — Built-in Gemini AI
            </span>
          </div>
          <p className="text-[#D4C2AD] text-[11px]">
            Powered by server-side <code className="text-[#D6A437]">gemini-3.1-flash-lite-image</code> for authentic South Indian café photography.
          </p>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-[#C66A32]" />
              <span>Built-in Gemini Image Studio</span>
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Generate brand-consistent Paanagam Café visuals directly via server-side Gemini.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setImageEngine('gemini')}
              className={`px-3 py-1.5 rounded-md border font-medium cursor-pointer ${
                imageEngine === 'gemini'
                  ? 'border-[#3B261C] bg-[#FFF8E7] text-[#3B261C]'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              Built-in Gemini Image
            </button>
            <button
              type="button"
              onClick={() => setImageEngine('poyo')}
              className={`px-3 py-1.5 rounded-md border font-medium cursor-pointer ${
                imageEngine === 'poyo'
                  ? 'border-blue-700 bg-blue-50 text-blue-900'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              PoYo (Nano Banana / FLUX)
            </button>
            <button
              type="button"
              onClick={() => setImageEngine('gemini')}
              className={`px-3 py-1.5 rounded-md border font-medium cursor-pointer ${
                imageEngine === 'gemini'
                  ? 'border-blue-700 bg-blue-50 text-blue-900'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              Gemini Direct
            </button>
          </div>
        </div>

        {/* PoYo Model Selector (Mode A / Mode B) when PoYo is active */}
        {imageEngine === 'poyo' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <button
              type="button"
              onClick={() => setSelectionMode('automatic')}
              className={`p-3 rounded-md border text-left cursor-pointer ${
                selectionMode === 'automatic'
                  ? 'border-blue-700 bg-blue-50 text-blue-950'
                  : 'border-slate-200 hover:bg-slate-50 text-slate-700'
              }`}
            >
              <p className="font-semibold flex items-center justify-between">
                <span>Mode A: Automatic (Random)</span>
                <span className="font-mono text-[10px] px-1.5 py-0.5 bg-blue-100 text-blue-800 rounded">
                  AUTO
                </span>
              </p>
              <p className="text-[11px] text-slate-600 mt-1">
                Randomly selects Nano Banana (<code className="font-mono">nano-banana</code>) or FLUX (
                <code className="font-mono">flux-3-klein</code>) and logs the chosen model.
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectionMode('manual');
                setManualModelFamily('nano_banana');
              }}
              className={`p-3 rounded-md border text-left cursor-pointer ${
                selectionMode === 'manual' && manualModelFamily === 'nano_banana'
                  ? 'border-blue-700 bg-blue-50 text-blue-950'
                  : 'border-slate-200 hover:bg-slate-50 text-slate-700'
              }`}
            >
              <p className="font-semibold flex items-center justify-between">
                <span>Mode B: Nano Banana</span>
                <span className="font-mono text-[10px] px-1.5 py-0.5 bg-slate-100 text-slate-800 rounded">
                  nano-banana
                </span>
              </p>
              <p className="text-[11px] text-slate-600 mt-1">
                Fast commercial food &amp; beverage photography with vibrant natural daylight.
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectionMode('manual');
                setManualModelFamily('flux');
              }}
              className={`p-3 rounded-md border text-left cursor-pointer ${
                selectionMode === 'manual' && manualModelFamily === 'flux'
                  ? 'border-blue-700 bg-blue-50 text-blue-950'
                  : 'border-slate-200 hover:bg-slate-50 text-slate-700'
              }`}
            >
              <p className="font-semibold flex items-center justify-between">
                <span>Mode B: FLUX</span>
                <span className="font-mono text-[10px] px-1.5 py-0.5 bg-slate-100 text-slate-800 rounded">
                  flux-3-klein
                </span>
              </p>
              <p className="text-[11px] text-slate-600 mt-1">
                High-detail photorealistic culinary textures, plating depth, and editorial lighting.
              </p>
            </button>
          </div>
        )}

        {/* GPT Image 2.6 Sunburst Options + Reference Image Editor */}
        {imageEngine === 'openrouter' && (
          <div className="p-3.5 rounded-md border border-blue-200 bg-blue-50/40 space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Sunburst Quality Tier
                </label>
                <select
                  value={sunburstQuality}
                  onChange={(e) => setSunburstQuality(e.target.value as any)}
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-md bg-white font-mono"
                >
                  <option value="low">low (Fast draft)</option>
                  <option value="medium">medium (Balanced)</option>
                  <option value="high">high (Recommended)</option>
                  <option value="xhigh">xhigh (Ultra detail)</option>
                  <option value="max">max (Studio print)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Output Format
                </label>
                <select
                  value={sunburstFormat}
                  onChange={(e) => setSunburstFormat(e.target.value as any)}
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-md bg-white font-mono"
                >
                  <option value="png">png (Lossless transparent-ready)</option>
                  <option value="jpeg">jpeg (Compact social photo)</option>
                  <option value="webp">webp (Web-optimised)</option>
                  <option value="gif">gif</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Reference Image Upload (Optional Edit)
                </label>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleUploadReferenceFile}
                  className="block w-full text-[11px] text-slate-700 file:mr-2 file:py-1.5 file:px-2.5 file:rounded file:border file:border-slate-300 file:bg-white file:text-slate-700 hover:file:bg-slate-50 cursor-pointer"
                />
              </div>
            </div>

            {(imageAssets.length > 0 || referenceImages.length > 0) && (
              <div className="space-y-1.5 pt-1 border-t border-blue-200/70">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-700">
                    Reference Images Attached for Sunburst Edit ({referenceImages.length}/4)
                  </span>
                  {referenceImages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setReferenceImages([])}
                      className="text-[11px] text-rose-700 hover:underline cursor-pointer"
                    >
                      Clear References
                    </button>
                  )}
                </div>
                {imageAssets.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {imageAssets
                      .filter((a) => a.dataUrl && !brokenIds[a.id])
                      .slice(0, 6)
                      .map((a) => {
                        const selected = referenceImages.includes(a.dataUrl);
                        return (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() =>
                              setReferenceImages((prev) =>
                                prev.includes(a.dataUrl)
                                  ? prev.filter((x) => x !== a.dataUrl)
                                  : [...prev, a.dataUrl].slice(0, 4)
                              )
                            }
                            className={`flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] cursor-pointer ${
                              selected
                                ? 'border-blue-700 bg-blue-100 text-blue-900 font-semibold'
                                : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            <img src={a.dataUrl} alt="" className="w-5 h-5 object-cover rounded" />
                            <span>#{a.id}</span>
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="md:col-span-2">
            <label className="block text-[11px] font-medium text-slate-700 mb-1">
              Visual Concept Preset
            </label>
            <div className="grid grid-cols-2 gap-2">
              {VISUAL_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setVisualPreset(preset)}
                  className={`px-3 py-2 text-left rounded-md border cursor-pointer ${
                    visualPreset === preset
                      ? 'border-blue-700 bg-blue-50 text-blue-900 font-medium'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-700 mb-1">Aspect Ratio</label>
            <select
              value={aspectRatio}
              onChange={(e) => setAspectRatio(e.target.value as any)}
              className="w-full px-2.5 py-2 border border-slate-300 rounded-md bg-white font-mono"
            >
              <option value="1:1">1:1 (Instagram Feed / GBP)</option>
              <option value="4:3">4:3 (Menu Card / Facebook)</option>
              <option value="3:4">3:4 (Portrait Menu Card)</option>
              <option value="3:2">3:2 (Editorial Horizontal)</option>
              <option value="2:3">2:3 (Editorial Poster)</option>
              <option value="9:16">9:16 (Stories / Reels Cover)</option>
              <option value="16:9">16:9 (Landscape Banner)</option>
              {imageEngine === 'openrouter' && <option value="auto">auto (Sunburst Auto)</option>}
            </select>
          </div>
        </div>

        <div className="text-xs">
          <label className="block text-[11px] font-medium text-slate-700 mb-1">
            Photorealistic Food Photography Prompt (Zero Embedded Text — Tamil Overlay Applied Separately in Step 10)
          </label>
          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-[11px]"
          />
        </div>

        {/* Generation & Mode C Regeneration Actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          {imageEngine === 'poyo' ? (
            <>
              <button
                type="button"
                disabled={busy || !prompt.trim()}
                onClick={() =>
                  onGenerateImage({
                    dailyCampaignId: activeCampaign?.id ?? null,
                    visualPreset,
                    prompt: prompt.trim(),
                    aspectRatio,
                    imageProvider: 'poyo',
                    selectionMode,
                    preferredModelFamily: selectionMode === 'manual' ? manualModelFamily : null,
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>
                  {busy
                    ? 'Submitting to PoYo...'
                    : selectionMode === 'automatic'
                      ? 'Generate with PoYo (Automatic Random Model)'
                      : `Generate with PoYo (${manualModelFamily === 'flux' ? 'FLUX' : 'Nano Banana'})`}
                </span>
              </button>

              <button
                type="button"
                disabled={busy || !prompt.trim()}
                onClick={() =>
                  onGenerateImage({
                    dailyCampaignId: activeCampaign?.id ?? null,
                    visualPreset,
                    prompt: prompt.trim(),
                    aspectRatio,
                    imageProvider: 'poyo',
                    selectionMode: 'regenerate',
                    previousModelFamily: currentModelFamily,
                    switchModelOnRegenerate: false,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>
                  Mode C: Regenerate ({currentModelFamily === 'flux' ? 'FLUX' : 'Nano Banana'})
                </span>
              </button>

              <button
                type="button"
                disabled={busy || !prompt.trim()}
                onClick={() =>
                  onGenerateImage({
                    dailyCampaignId: activeCampaign?.id ?? null,
                    visualPreset,
                    prompt: prompt.trim(),
                    aspectRatio,
                    imageProvider: 'poyo',
                    selectionMode: 'regenerate',
                    previousModelFamily: currentModelFamily,
                    switchModelOnRegenerate: true,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-800 bg-blue-50 hover:bg-blue-100 border border-blue-200 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>
                  Mode C: Switch Model &amp; Regenerate (→{' '}
                  {currentModelFamily === 'flux' ? 'Nano Banana' : 'FLUX'})
                </span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={busy || !prompt.trim()}
              onClick={() =>
                onGenerateImage({
                  dailyCampaignId: activeCampaign?.id ?? null,
                  visualPreset,
                  prompt: prompt.trim(),
                  aspectRatio,
                  imageProvider: imageEngine,
                  imageModel:
                    imageEngine === 'openrouter' ? 'openai/gpt-image-2.6-sunburst' : undefined,
                  quality: imageEngine === 'openrouter' ? sunburstQuality : undefined,
                  outputFormat: imageEngine === 'openrouter' ? sunburstFormat : undefined,
                  referenceImages:
                    imageEngine === 'openrouter' && referenceImages.length > 0
                      ? referenceImages
                      : undefined,
                })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>
                {busy
                  ? 'Generating Visual...'
                  : imageEngine === 'openrouter'
                    ? referenceImages.length > 0
                      ? `Edit Image with GPT Image 2.6 Sunburst (${referenceImages.length} ref)`
                      : `Generate with GPT Image 2.6 Sunburst (${sunburstQuality})`
                    : 'Generate with Google Gemini Image'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Generated Image Gallery with Sunburst & PoYo Metadata */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <h3 className="text-xs font-semibold text-slate-900">
          Generated Image Gallery ({imageAssets.length})
        </h3>
        {imageAssets.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">
            Zero generated image assets yet. Use GPT Image 2.6 Sunburst or PoYo Image Intelligence above to create photorealistic food photography.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {imageAssets.map((asset) => {
              const isProcessing =
                asset.generationStatus === 'processing' ||
                asset.generationStatus === 'not_started' ||
                asset.generationStatus === 'submitting';
              const isFailed = asset.generationStatus === 'failed' || asset.acceptanceStatus === 'rejected';

              return (
                <div key={asset.id} className="border border-slate-200 rounded-md overflow-hidden flex flex-col">
                  {isProcessing ? (
                    <div className="w-full h-48 bg-slate-900 text-white flex flex-col items-center justify-center p-4 text-center space-y-2">
                      <RefreshCw className="w-5 h-5 animate-spin text-blue-400" />
                      <p className="text-xs font-semibold">
                        PoYo Task In Progress ({asset.modelDisplayName || asset.modelId || 'PoYo'})
                      </p>
                      <p className="text-[11px] text-slate-300 font-mono">
                        Task ID: {asset.poyoTaskId || 'pending'} · Status: {asset.generationStatus}
                      </p>
                      {onCheckPoyoStatus && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onCheckPoyoStatus(asset.id, activeCampaign?.id ?? null)}
                          className="px-2.5 py-1 text-[11px] font-medium bg-blue-600 hover:bg-blue-500 text-white rounded cursor-pointer"
                        >
                          Refresh PoYo Status
                        </button>
                      )}
                    </div>
                  ) : isFailed ? (
                    <div className="w-full h-48 bg-red-50 text-red-800 flex flex-col items-center justify-center p-4 text-center space-y-1">
                      <XCircle className="w-5 h-5 text-red-600" />
                      <p className="text-xs font-semibold">Image Generation Failed</p>
                      <p className="text-[11px]">{asset.errorMessage || 'Task failed on provider.'}</p>
                    </div>
                  ) : !brokenIds[asset.id] && asset.dataUrl ? (
                    <img
                      src={asset.dataUrl}
                      alt={asset.promptUsed}
                      onError={() => setBrokenIds((prev) => ({ ...prev, [asset.id]: true }))}
                      className="w-full h-48 object-cover bg-slate-100"
                    />
                  ) : (
                    <div className="w-full h-48 bg-slate-100 flex items-center justify-center text-xs text-slate-500 px-4 text-center">
                      Cached media binary expired on container restart — regenerate image.
                    </div>
                  )}
                  <div className="p-3 space-y-1.5 text-xs flex-1 flex flex-col justify-between">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-slate-800 truncate">
                          Asset #{asset.id} · {asset.modelDisplayName || asset.provider}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-mono rounded shrink-0 ${
                            isProcessing
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : isFailed
                                ? 'bg-red-50 text-red-800 border border-red-200'
                                : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          }`}
                        >
                          {asset.generationStatus || 'completed'}
                        </span>
                      </div>
                      {asset.poyoTaskId ? (
                        <p className="font-mono text-[10px] text-slate-500 truncate">
                          Task: {asset.poyoTaskId} · Mode: {asset.selectionMode || 'auto'}
                          {asset.generationTimeMs ? ` · ${asset.generationTimeMs}ms` : ''}
                        </p>
                      ) : (
                        <p className="font-mono text-[10px] text-slate-500 truncate">
                          {[
                            asset.quality ? `Quality: ${asset.quality}` : null,
                            asset.aspectRatio ? asset.aspectRatio : null,
                            asset.outputFormat ? asset.outputFormat.toUpperCase() : null,
                            asset.referenceImageCount ? `${asset.referenceImageCount} ref` : null,
                            typeof asset.estimatedCostUsd === 'number'
                              ? `$${asset.estimatedCostUsd.toFixed(4)}`
                              : null,
                            asset.generationTimeMs ? `${asset.generationTimeMs}ms` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                      <p className="text-slate-700 line-clamp-2 text-[11px]">{asset.promptUsed}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export function VideoGenerationSection({
  studio,
  activeCampaign,
  busy,
  onGenerateVideo,
}: {
  studio: ContentStudioWorkspaceResponse;
  activeCampaign: DailyCampaignRecommendationRecord | null;
  busy: boolean;
  onGenerateVideo: (params: {
    dailyCampaignId: number | null;
    videoType: string;
    voiceoverLanguage: 'ta' | 'en' | 'bilingual';
    topic: string;
  }) => Promise<void>;
}) {
  const [videoType, setVideoType] = useState(VIDEO_TYPES[0]);
  const [voiceoverLanguage, setVoiceoverLanguage] = useState<'ta' | 'en' | 'bilingual'>('bilingual');
  const [topic, setTopic] = useState(
    activeCampaign?.videoPrompt ||
      `Fresh kitchen preparation of ${activeCampaign?.selectedMenuItemName || 'signature dish'}`
  );

  useEffect(() => {
    if (activeCampaign) {
      setTopic(
        activeCampaign.videoPrompt ||
          `Fresh kitchen preparation of ${activeCampaign.selectedMenuItemName}`
      );
    }
  }, [activeCampaign?.id]);

  const brief = activeCampaign?.selectedVideoBrief;

  return (
    <div className="space-y-6">
      {/* Honest Capability Disclosure */}
      <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 text-xs text-amber-900 flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold">Video Render Capability Disclosure</p>
          <p className="mt-0.5">{studio.videoRenderCapability.disclosure}</p>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Film className="w-4 h-4 text-blue-700" />
            <span>Short-Form Reels &amp; Bilingual Storyboard Generator</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Creates scene-by-scene camera cues, text overlays, and Tamil/English voiceover scripts for Instagram Reels, YouTube Shorts, and WhatsApp Status.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block text-[11px] font-medium text-slate-700 mb-1">Video Format</label>
            <select
              value={videoType}
              onChange={(e) => setVideoType(e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
            >
              {VIDEO_TYPES.map((vt) => (
                <option key={vt} value={vt}>
                  {vt}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-700 mb-1">
              Voiceover Language
            </label>
            <select
              value={voiceoverLanguage}
              onChange={(e) => setVoiceoverLanguage(e.target.value as 'ta' | 'en' | 'bilingual')}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
            >
              <option value="bilingual">Bilingual (தமிழ் + English)</option>
              <option value="ta">Tamil Only (தமிழ்)</option>
              <option value="en">English Only</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-700 mb-1">Story Topic</label>
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md"
            />
          </div>
        </div>

        <button
          type="button"
          disabled={busy || !topic.trim()}
          onClick={() =>
            onGenerateVideo({
              dailyCampaignId: activeCampaign?.id ?? null,
              videoType,
              voiceoverLanguage,
              topic: topic.trim(),
            })
          }
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
        >
          <Film className="w-3.5 h-3.5" />
          <span>{busy ? 'Generating Storyboard...' : 'Generate Video Script & 4-Scene Storyboard'}</span>
        </button>
      </div>

      {brief && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-xs font-semibold text-slate-900">
              Storyboard ({brief.videoType || videoType}) · Voiceover: {brief.voiceoverLanguage}
            </h3>
            <span className="text-[11px] font-mono text-slate-500">
              {brief.renderProviderStatus}
            </span>
          </div>

          {brief.script && (
            <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5 text-xs space-y-1">
              <p className="font-semibold text-slate-800">Voiceover Script</p>
              <p className="text-slate-700 whitespace-pre-line leading-relaxed">{brief.script}</p>
            </div>
          )}

          {brief.scenes && brief.scenes.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {brief.scenes.map((sc) => (
                <div key={sc.sceneNumber} className="border border-slate-200 rounded-md p-3 space-y-1.5">
                  <div className="flex items-center justify-between font-mono text-[11px] text-slate-500">
                    <span>SCENE {sc.sceneNumber}</span>
                    <span>{sc.durationSec}s</span>
                  </div>
                  <p className="text-slate-800 font-medium">{sc.visual}</p>
                  <p className="text-[11px] text-blue-800 bg-blue-50 px-2 py-1 rounded">
                    Overlay: {sc.overlayText}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function CampaignPreviewSection({
  restaurantName,
  activeCampaign,
  assets,
}: {
  restaurantName: string;
  activeCampaign: DailyCampaignRecommendationRecord | null;
  assets: AssetItem[];
}) {
  const [previewChannel, setPreviewChannel] = useState('Instagram');
  const [showTamilOverlay, setShowTamilOverlay] = useState(true);
  const [overlayLayout, setOverlayLayout] = useState<'bottom_card' | 'top_bottom' | 'minimal'>(
    'bottom_card'
  );
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  if (!activeCampaign) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
        Select or generate a campaign in Step 5 to preview channel-ready layouts.
      </div>
    );
  }

  const linkedAsset = activeCampaign.selectedImageAssetId
    ? assets.find((a) => a.id === activeCampaign.selectedImageAssetId)
    : assets.find((a) => a.type === 'image' && a.generationStatus !== 'failed') || null;

  const handleExportCompositeCanvas = async () => {
    if (!linkedAsset?.dataUrl) return;
    setExportStatus('Rendering controlled Tamil overlay onto Canvas...');
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Could not load source image into Canvas.'));
        img.src = linkedAsset.dataUrl;
      });

      const canvas = document.createElement('canvas');
      const width = img.naturalWidth || 1080;
      const height = img.naturalHeight || 1080;
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');

      ctx.drawImage(img, 0, 0, width, height);

      if (showTamilOverlay) {
        const grad = ctx.createLinearGradient(0, height * 0.55, 0, height);
        grad.addColorStop(0, 'rgba(15, 23, 42, 0)');
        grad.addColorStop(1, 'rgba(15, 23, 42, 0.92)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, height * 0.55, width, height * 0.45);

        ctx.fillStyle = '#ffffff';
        ctx.font = `bold ${Math.round(width * 0.042)}px sans-serif`;
        ctx.fillText(activeCampaign.headline.slice(0, 48), width * 0.06, height * 0.82);

        ctx.fillStyle = '#93c5fd';
        ctx.font = `600 ${Math.round(width * 0.032)}px sans-serif`;
        const dishLine = `${activeCampaign.selectedMenuItemTamilName || activeCampaign.selectedMenuItemName} · ${activeCampaign.selectedMenuItemPrice}`;
        ctx.fillText(dishLine, width * 0.06, height * 0.88);

        ctx.fillStyle = '#e2e8f0';
        ctx.font = `500 ${Math.round(width * 0.026)}px sans-serif`;
        ctx.fillText(`${restaurantName} — ${activeCampaign.cta.slice(0, 55)}`, width * 0.06, height * 0.94);
      }

      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `paanagam-campaign-${activeCampaign.id}-tamil-composite.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setExportStatus('Exported composite PNG with controlled Tamil text layer.');
    } catch (err: any) {
      setExportStatus(err?.message || 'Canvas export failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Eye className="w-4 h-4 text-blue-700" />
              <span>Multi-Channel Campaign Preview &amp; Controlled Tamil Text Overlay</span>
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Renders Tamil typography in a dedicated controlled layer over raw PoYo food photography so Tamil lettering is 100% accurate and never distorted by the image model.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {['Instagram', 'Facebook', 'WhatsApp', 'Google Business'].map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => setPreviewChannel(ch)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap ${
                  previewChannel === ch
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {ch}
              </button>
            ))}
          </div>
        </div>

        {/* Controlled Tamil Overlay Layer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={showTamilOverlay}
                onChange={(e) => setShowTamilOverlay(e.target.checked)}
                className="rounded border-slate-300 text-blue-700"
              />
              <span>Enable Controlled Tamil Text Overlay Layer</span>
            </label>

            <select
              value={overlayLayout}
              disabled={!showTamilOverlay}
              onChange={(e) =>
                setOverlayLayout(e.target.value as 'bottom_card' | 'top_bottom' | 'minimal')
              }
              className="px-2.5 py-1 border border-slate-300 rounded-md bg-white text-xs"
            >
              <option value="bottom_card">Layout: Bottom Heritage Gradient Card</option>
              <option value="top_bottom">Layout: Top Brand Bar + Bottom Headline/CTA</option>
              <option value="minimal">Layout: Minimal Dish &amp; Price Pill</option>
            </select>
          </div>

          {linkedAsset?.dataUrl && (
            <button
              type="button"
              onClick={handleExportCompositeCanvas}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Export Composite PNG (Canvas)</span>
            </button>
          )}
        </div>

        {exportStatus && (
          <p className="text-[11px] font-mono text-blue-800 bg-blue-50 px-3 py-1.5 rounded border border-blue-200">
            {exportStatus}
          </p>
        )}
      </div>

      <div className="max-w-xl mx-auto bg-white border border-slate-300 rounded-xl overflow-hidden shadow-xs">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-900">{restaurantName}</p>
            <p className="text-[11px] text-slate-500">
              {previewChannel} Post Preview
              {linkedAsset?.modelDisplayName ? ` · PoYo ${linkedAsset.modelDisplayName}` : ''}
            </p>
          </div>
          <span className="text-[11px] font-mono text-emerald-700 flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{activeCampaign.antiDeceptionPassed ? 'Verified Honest Copy' : 'Check Guardrails'}</span>
          </span>
        </div>

        {linkedAsset && linkedAsset.dataUrl ? (
          <div className="relative w-full h-80 bg-slate-900 overflow-hidden">
            <img
              src={linkedAsset.dataUrl}
              alt={activeCampaign.selectedMenuItemName}
              className="w-full h-full object-cover"
            />
            {showTamilOverlay && overlayLayout === 'top_bottom' && (
              <div className="absolute top-3 left-3 right-3 flex items-center justify-between px-3 py-1.5 rounded-md bg-slate-950/75 text-white text-[11px] backdrop-blur-xs">
                <span className="font-semibold">{restaurantName}</span>
                <span className="font-mono text-amber-300">
                  {activeCampaign.selectedMenuItemPrice}
                </span>
              </div>
            )}
            {showTamilOverlay && overlayLayout !== 'minimal' && (
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/95 via-slate-950/75 to-transparent p-4 text-white space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2 py-0.5 text-[10px] font-semibold bg-amber-500 text-slate-950 rounded">
                    {activeCampaign.selectedMenuItemTamilName || activeCampaign.selectedMenuItemName} ·{' '}
                    {activeCampaign.selectedMenuItemPrice}
                  </span>
                  <span className="text-[10px] font-mono text-slate-300">
                    Controlled Tamil Layer
                  </span>
                </div>
                <p className="text-sm font-bold leading-snug">{activeCampaign.headline}</p>
                <p className="text-[11px] text-blue-200 font-medium">{activeCampaign.cta}</p>
              </div>
            )}
            {showTamilOverlay && overlayLayout === 'minimal' && (
              <div className="absolute bottom-3 left-3 right-3 bg-slate-950/85 text-white px-3.5 py-2 rounded-lg flex items-center justify-between gap-2 backdrop-blur-xs">
                <span className="text-xs font-semibold truncate">
                  {activeCampaign.selectedMenuItemTamilName || activeCampaign.selectedMenuItemName}
                </span>
                <span className="font-mono text-xs text-amber-300 shrink-0">
                  {activeCampaign.selectedMenuItemPrice}
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="w-full h-48 bg-slate-50 border-b border-slate-100 flex flex-col items-center justify-center p-6 text-center">
            <ImageIcon className="w-6 h-6 text-slate-400 mb-1.5" />
            <p className="text-xs font-medium text-slate-700">No Completed PoYo Image Attached Yet</p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Generate an authentic food visual with PoYo (Nano Banana or FLUX) in Step 8 (Image Generation).
            </p>
          </div>
        )}

        <div className="p-5 space-y-3 text-xs">
          <p className="text-sm font-semibold text-slate-900">{activeCampaign.headline}</p>
          <p className="text-slate-900 whitespace-pre-line leading-relaxed">
            {activeCampaign.tamilCaption}
          </p>
          <p className="text-slate-700 whitespace-pre-line leading-relaxed pt-2 border-t border-slate-100">
            {activeCampaign.englishCaption}
          </p>
          {activeCampaign.offerDetails && (
            <p className="text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2.5 py-1.5 font-medium">
              Offer: {activeCampaign.offerDetails}
            </p>
          )}
          <p className="font-semibold text-slate-900">CTA: {activeCampaign.cta}</p>
          <p className="text-blue-700">{activeCampaign.hashtags.join(' ')}</p>
        </div>
      </div>
    </div>
  );
}

export function ApprovalAndPublishingSection({
  workspace,
  studio,
  activeCampaign,
  userRole,
  busy,
  onSelectCampaign,
  onWorkflowAction,
}: {
  workspace: WorkspaceData;
  studio: ContentStudioWorkspaceResponse;
  activeCampaign: DailyCampaignRecommendationRecord | null;
  userRole: 'owner' | 'manager' | 'operator';
  busy: boolean;
  onSelectCampaign: (id: number) => void;
  onWorkflowAction: (
    campaignId: number,
    payload: {
      action: 'submit_approval' | 'approve' | 'reject' | 'schedule' | 'publish';
      rejectionReason?: string;
      scheduledAt?: string;
      publishChannel?: string;
      overrideComplianceBlock?: boolean;
    }
  ) => Promise<void>;
}) {
  const canApprove = userRole === 'owner' || userRole === 'manager';
  const [rejectionReason, setRejectionReason] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [publishChannel, setPublishChannel] = useState('Instagram');
  const [complianceReport, setComplianceReport] = useState<ComplianceValidationReport | null>(null);
  const [checkingCompliance, setCheckingCompliance] = useState(false);
  const [interceptedWorkflow, setInterceptedWorkflow] = useState<{
    action: 'submit_approval' | 'approve';
    message: string;
  } | null>(null);

  // Send to Make (PBOS AI Studio -> Make EU2 owner-approval webhook) state
  const [makePlatform, setMakePlatform] = useState<'Facebook' | 'Instagram' | 'Google Business Profile'>('Instagram');
  const [makePostType, setMakePostType] = useState<'Post' | 'Reel' | 'Carousel' | 'Offer'>('Post');
  const [makePageName, setMakePageName] = useState(
    () => workspace.restaurant?.name || 'Paanagam Café'
  );
  const [makeMediaUrl, setMakeMediaUrl] = useState('');
  const [sendingToMake, setSendingToMake] = useState(false);
  const [makeStatusState, setMakeStatusState] = useState<{
    kind: 'idle' | 'success' | 'error';
    message: string;
    httpStatus: number | null;
    makeResponse: unknown;
    failedJobId: string | null;
    duplicatePrevented?: boolean;
  }>({
    kind: 'idle',
    message: '',
    httpStatus: null,
    makeResponse: null,
    failedJobId: null,
  });
  const [sentMakeFingerprints, setSentMakeFingerprints] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setMakeStatusState({
      kind: 'idle',
      message: '',
      httpStatus: null,
      makeResponse: null,
      failedJobId: null,
    });
    const linked = activeCampaign?.selectedImageAssetId
      ? workspace.assets?.find((a) => a.id === activeCampaign.selectedImageAssetId)
      : undefined;
    const remoteUrl =
      linked?.dataUrl && /^https?:\/\//i.test(linked.dataUrl) ? linked.dataUrl : '';
    setMakeMediaUrl(remoteUrl);
  }, [activeCampaign?.id, activeCampaign?.selectedImageAssetId, workspace.assets]);

  const makeCaptionText = useMemo(() => {
    if (!activeCampaign) return '';
    return [
      activeCampaign.headline,
      activeCampaign.tamilCaption,
      activeCampaign.englishCaption,
      activeCampaign.offerDetails ? `Offer: ${activeCampaign.offerDetails}` : '',
      activeCampaign.cta,
      (activeCampaign.hashtags || []).join(' '),
    ]
      .filter(Boolean)
      .join('\n\n');
  }, [activeCampaign]);

  const currentMakeFingerprint = useMemo(() => {
    if (!activeCampaign) return '';
    return JSON.stringify({
      id: activeCampaign.id,
      version: activeCampaign.version,
      platform: makePlatform,
      pageName: makePageName.trim(),
      postType: makePostType,
      caption: makeCaptionText,
      mediaUrl: makeMediaUrl.trim(),
      scheduledAt: scheduledAt.trim(),
    });
  }, [activeCampaign, makePlatform, makePageName, makePostType, makeCaptionText, makeMediaUrl, scheduledAt]);

  const alreadySentToMake = Boolean(
    currentMakeFingerprint && sentMakeFingerprints[currentMakeFingerprint]
  );

  const runCampaignComplianceCheck = async (campaign: DailyCampaignRecommendationRecord) => {
    setCheckingCompliance(true);
    try {
      const linkedAsset = campaign.selectedImageAssetId
        ? workspace.assets?.find((a) => a.id === campaign.selectedImageAssetId)
        : undefined;
      const combinedCaption = [
        campaign.headline,
        campaign.tamilCaption,
        campaign.englishCaption,
        campaign.offerDetails ? `Offer: ${campaign.offerDetails}` : '',
        campaign.cta,
      ]
        .filter(Boolean)
        .join('\n\n');

      const res = await apiRequest<{ report: ComplianceValidationReport }>(
        '/api/v1/compliance/validate',
        {
          method: 'POST',
          body: JSON.stringify({
            restaurantId: workspace.restaurant.id,
            draft: {
              title: campaign.headline,
              platform: publishChannel,
              platforms: ['facebook', 'instagram', 'google_business'],
              postType: makePostType,
              caption: combinedCaption,
              hashtags: campaign.hashtags || [],
              cta: campaign.cta || '',
              hasMedia: Boolean(linkedAsset || makeMediaUrl.trim()),
              mediaType: linkedAsset?.type || (makeMediaUrl.trim() ? 'image' : null),
              mediaFormat: linkedAsset?.outputFormat || null,
              mediaUrl: makeMediaUrl.trim() || linkedAsset?.dataUrl || null,
              aspectRatio: linkedAsset?.aspectRatio || null,
            },
          }),
        }
      );
      if (res?.report) {
        setComplianceReport(res.report);
        if (res.report.status !== 'blocked') {
          setInterceptedWorkflow(null);
        }
      }
    } catch {
      // Non-blocking preview error; server enforcement still runs on submission
    } finally {
      setCheckingCompliance(false);
    }
  };

  useEffect(() => {
    setInterceptedWorkflow(null);
    if (!activeCampaign) {
      setComplianceReport(null);
      return;
    }
    let cancelled = false;
    (async () => {
      if (cancelled) return;
      await runCampaignComplianceCheck(activeCampaign);
    })();
    return () => {
      cancelled = true;
    };
  }, [
    activeCampaign?.id,
    activeCampaign?.version,
    activeCampaign?.selectedImageAssetId,
    activeCampaign?.headline,
    activeCampaign?.englishCaption,
    activeCampaign?.tamilCaption,
  ]);

  const handleGuardedWorkflowAction = async (
    action: 'submit_approval' | 'approve' | 'reject' | 'schedule' | 'publish',
    extra?: {
      rejectionReason?: string;
      scheduledAt?: string;
      publishChannel?: string;
      overrideComplianceBlock?: boolean;
    }
  ) => {
    if (!activeCampaign) return;
    try {
      await onWorkflowAction(activeCampaign.id, { action, ...extra });
      setInterceptedWorkflow(null);
    } catch (err: any) {
      if (
        (err?.code === 'COMPLIANCE_VALIDATION_FAILED' || err?.status === 422) &&
        err?.data?.complianceReport
      ) {
        const report = err.data.complianceReport as ComplianceValidationReport;
        setComplianceReport(report);
        if (action === 'submit_approval' || action === 'approve') {
          setInterceptedWorkflow({
            action,
            message: err?.message || report.summary,
          });
        }
      }
    }
  };

  const handleSendToMake = async (forceRetry = false) => {
    if (!activeCampaign || sendingToMake) return;
    if (!forceRetry && alreadySentToMake) {
      setMakeStatusState((prev) => ({
        ...prev,
        kind: 'success',
        duplicatePrevented: true,
        message: 'Duplicate submission prevented: this exact content payload was already sent to Make.',
      }));
      return;
    }

    setSendingToMake(true);
    try {
      const scheduledIso = scheduledAt ? new Date(scheduledAt).toISOString() : null;
      const response = await apiRequest<{
        ok: boolean;
        duplicatePrevented?: boolean;
        httpStatus: number | null;
        makeResponse: unknown;
        job?: { jobId?: string };
        message: string;
      }>('/api/v1/pbos/make/send-social-content', {
        method: 'POST',
        body: JSON.stringify({
          campaignId: activeCampaign.id,
          platform: makePlatform,
          pageName: makePageName.trim() || workspace.restaurant?.name || 'Paanagam Café',
          postType: makePostType,
          caption: makeCaptionText,
          mediaUrl: makeMediaUrl.trim() || null,
          scheduledAt: scheduledIso,
          forceRetry,
        }),
      });

      setSentMakeFingerprints((prev) => ({
        ...prev,
        [currentMakeFingerprint]: true,
      }));
      setMakeStatusState({
        kind: 'success',
        message: response.message,
        httpStatus: response.httpStatus,
        makeResponse: response.makeResponse,
        failedJobId: null,
        duplicatePrevented: response.duplicatePrevented,
      });
    } catch (err: any) {
      const payload = err?.data || err?.response || {};
      const failedJobId =
        typeof payload?.job?.jobId === 'string' ? payload.job.jobId : null;
      setMakeStatusState({
        kind: 'error',
        message: err?.message || 'Failed to send content to Make webhook.',
        httpStatus: typeof payload?.httpStatus === 'number' ? payload.httpStatus : err?.status ?? null,
        makeResponse: payload?.makeResponse ?? null,
        failedJobId,
      });
    } finally {
      setSendingToMake(false);
    }
  };

  const handleRetryFailedMakeJob = async () => {
    if (sendingToMake) return;
    if (!makeStatusState.failedJobId) {
      await handleSendToMake(true);
      return;
    }
    setSendingToMake(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        job?: { jobId?: string; httpStatus?: number | null; lastResponseBody?: string | null };
        message: string;
      }>(`/api/v1/pbos/make/jobs/${encodeURIComponent(makeStatusState.failedJobId)}/retry`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setSentMakeFingerprints((prev) => ({
        ...prev,
        [currentMakeFingerprint]: true,
      }));
      setMakeStatusState({
        kind: 'success',
        message: res.message,
        httpStatus: res.job?.httpStatus ?? 200,
        makeResponse: res.job?.lastResponseBody ?? res.message,
        failedJobId: null,
      });
    } catch (err: any) {
      const payload = err?.data || {};
      setMakeStatusState((prev) => ({
        ...prev,
        kind: 'error',
        message: err?.message || 'Retry sending to Make failed.',
        httpStatus: typeof payload?.job?.httpStatus === 'number' ? payload.job.httpStatus : prev.httpStatus,
        makeResponse: payload?.job?.lastResponseBody ?? prev.makeResponse,
      }));
    } finally {
      setSendingToMake(false);
    }
  };

  const pendingQueue = studio.dailyCampaignHistory.filter(
    (c) => c.status === 'Awaiting Approval' || c.status === 'Draft' || c.status === 'Content Generated'
  );

  return (
    <div className="space-y-6">
      {!activeCampaign ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
          Select or generate a campaign first to manage approvals, scheduling, and external publishing.
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Approval &amp; Publishing Gate — {activeCampaign.headline}
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Current Status: <strong className="text-slate-900">{activeCampaign.status}</strong> · Version{' '}
                <span className="font-mono">v{activeCampaign.version}</span>
                {activeCampaign.approvedVersion
                  ? ` (Approved v${activeCampaign.approvedVersion} by ${activeCampaign.approvedByEmail || 'Owner'})`
                  : ' (Unapproved)'}
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              Auto-publish disabled · Explicit owner approval required
            </span>
          </div>

          {/* 9-State Lifecycle Progress */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-[11px]">
            {LIFECYCLE_STEPS.map((step) => {
              const isCurrent = activeCampaign.status === step;
              return (
                <div
                  key={step}
                  className={`px-2.5 py-2 rounded border text-center font-medium ${
                    isCurrent
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-slate-50 text-slate-600 border-slate-200'
                  }`}
                >
                  {step}
                </div>
              );
            })}
          </div>

          {activeCampaign.rejectionReason && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
              <strong>Rejection Note:</strong> {activeCampaign.rejectionReason}
            </div>
          )}
          {activeCampaign.publishNote && (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700 font-mono">
              {activeCampaign.publishNote}
            </div>
          )}

          {/* Pre-Approval Compliance Validator Gate */}
          <ComplianceValidatorPanel
            report={complianceReport}
            loading={checkingCompliance}
            interceptedMessage={interceptedWorkflow?.message || null}
            onRevalidate={() => {
              if (activeCampaign) void runCampaignComplianceCheck(activeCampaign);
            }}
            canOwnerOverride={
              userRole === 'owner' &&
              activeCampaign.status !== 'Published' &&
              Boolean(interceptedWorkflow || complianceReport?.status === 'blocked')
            }
            ownerOverrideLabel={
              (interceptedWorkflow?.action || 'submit_approval') === 'approve'
                ? `Owner Override & Approve v${activeCampaign.version}`
                : `Owner Override & Submit v${activeCampaign.version}`
            }
            onOwnerOverride={() =>
              void handleGuardedWorkflowAction(
                interceptedWorkflow?.action ||
                  (activeCampaign.status === 'Awaiting Approval' ? 'approve' : 'submit_approval'),
                { overrideComplianceBlock: true }
              )
            }
            overrideBusy={busy}
          />

          {/* Action Controls */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
            <div className="border border-slate-200 rounded-md p-4 space-y-3 text-xs">
              <p className="font-semibold text-slate-900">Step A: Review &amp; Owner Approval</p>
              <div className="flex flex-wrap gap-2">
                {activeCampaign.status !== 'Awaiting Approval' &&
                  activeCampaign.status !== 'Approved' &&
                  activeCampaign.status !== 'Published' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleGuardedWorkflowAction('submit_approval')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Submit v{activeCampaign.version} for Approval</span>
                    </button>
                  )}

                {canApprove && activeCampaign.status !== 'Published' && (
                  <button
                    type="button"
                    disabled={
                      busy ||
                      (activeCampaign.status === 'Approved' &&
                        activeCampaign.approvedVersion === activeCampaign.version)
                    }
                    onClick={() => void handleGuardedWorkflowAction('approve')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Approve v{activeCampaign.version}</span>
                  </button>
                )}
              </div>

              {canApprove && activeCampaign.status !== 'Published' && (
                <div className="flex gap-2 pt-2 border-t border-slate-100">
                  <input
                    type="text"
                    placeholder="Reason for rejection..."
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded-md"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleGuardedWorkflowAction('reject', {
                        rejectionReason: rejectionReason.trim() || 'Requires revision',
                      })
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Reject</span>
                  </button>
                </div>
              )}
            </div>

            <div className="border border-slate-200 rounded-md p-4 space-y-3 text-xs">
              <p className="font-semibold text-slate-900">
                Step B: Schedule or Dispatch (Requires Approved v{activeCampaign.version})
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Destination Channel</label>
                  <select
                    value={publishChannel}
                    onChange={(e) => setPublishChannel(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
                  >
                    <option value="Instagram">Instagram</option>
                    <option value="Facebook">Facebook</option>
                    <option value="WhatsApp">WhatsApp</option>
                    <option value="Google Business">Google Business</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Schedule Date/Time</label>
                  <input
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md font-mono text-[11px]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={
                    !canApprove ||
                    busy ||
                    activeCampaign.approvedVersion !== activeCampaign.version ||
                    !scheduledAt
                  }
                  onClick={() =>
                    onWorkflowAction(activeCampaign.id, {
                      action: 'schedule',
                      scheduledAt: new Date(scheduledAt).toISOString(),
                      publishChannel,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Schedule Campaign</span>
                </button>

                <button
                  type="button"
                  disabled={
                    !canApprove ||
                    busy ||
                    activeCampaign.approvedVersion !== activeCampaign.version
                  }
                  onClick={() =>
                    onWorkflowAction(activeCampaign.id, {
                      action: 'publish',
                      publishChannel,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-md cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Publish Now</span>
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Connected channels:{' '}
                {workspace.integrations
                  .filter((i) => i.status === 'connected')
                  .map((i) => i.provider)
                  .join(', ') || 'None connected'}
              </p>
            </div>
          </div>

          {/* Step C: Send to Make EU2 (Owner Approval Queue — Never Publishes Directly) */}
          <div className="border border-[#D6A437]/50 bg-[#FFF8E7]/60 rounded-lg p-4 space-y-3 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <p className="font-semibold text-[#3B261C]">
                  Step C: Send to Make (Owner Approval Workflow)
                </p>
                <p className="text-[11px] text-[#6B5142]">
                  Dispatches <span className="font-mono">social_content_ready</span> securely via server-side{' '}
                  <span className="font-mono">MAKE_WEBHOOK_URL</span> with{' '}
                  <span className="font-mono">approval_status: "pending"</span>. Does not publish directly to social media.
                </p>
              </div>
              {alreadySentToMake && (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-100 text-emerald-800 text-[11px] font-medium shrink-0">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Sent to Make
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#6B5142] mb-1">Platform</label>
                <select
                  value={makePlatform}
                  onChange={(e) =>
                    setMakePlatform(
                      e.target.value as 'Facebook' | 'Instagram' | 'Google Business Profile'
                    )
                  }
                  className="w-full px-2.5 py-1.5 border border-[#E8DEC8] rounded-md bg-white text-[#3B261C]"
                >
                  <option value="Instagram">Instagram</option>
                  <option value="Facebook">Facebook</option>
                  <option value="Google Business Profile">Google Business Profile</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-[#6B5142] mb-1">Post Type</label>
                <select
                  value={makePostType}
                  onChange={(e) =>
                    setMakePostType(e.target.value as 'Post' | 'Reel' | 'Carousel' | 'Offer')
                  }
                  className="w-full px-2.5 py-1.5 border border-[#E8DEC8] rounded-md bg-white text-[#3B261C]"
                >
                  <option value="Post">Post</option>
                  <option value="Reel">Reel</option>
                  <option value="Carousel">Carousel</option>
                  <option value="Offer">Offer</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-[#6B5142] mb-1">Page Name</label>
                <input
                  type="text"
                  value={makePageName}
                  onChange={(e) => setMakePageName(e.target.value)}
                  placeholder="Paanagam Café"
                  className="w-full px-2.5 py-1.5 border border-[#E8DEC8] rounded-md bg-white text-[#3B261C]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#6B5142] mb-1">Media URL (Optional)</label>
                <input
                  type="url"
                  value={makeMediaUrl}
                  onChange={(e) => setMakeMediaUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-2.5 py-1.5 border border-[#E8DEC8] rounded-md bg-white text-[#3B261C]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={sendingToMake || busy || !makeCaptionText || alreadySentToMake}
                onClick={() => void handleSendToMake(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold text-white bg-[#3B261C] hover:bg-[#4F3528] disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
              >
                {sendingToMake ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Sending to Make...</span>
                  </>
                ) : alreadySentToMake ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Already Sent to Make</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>Send to Make</span>
                  </>
                )}
              </button>

              {makeStatusState.kind === 'error' && (
                <button
                  type="button"
                  disabled={sendingToMake}
                  onClick={() => void handleRetryFailedMakeJob()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 font-semibold text-rose-800 bg-rose-100 hover:bg-rose-200 border border-rose-300 rounded-md cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${sendingToMake ? 'animate-spin' : ''}`} />
                  <span>Retry Sending to Make</span>
                </button>
              )}
            </div>

            {makeStatusState.kind !== 'idle' && (
              <div
                className={`p-3 rounded-md border text-xs space-y-1.5 ${
                  makeStatusState.kind === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-semibold">
                  <span>{makeStatusState.message}</span>
                  {makeStatusState.httpStatus !== null && (
                    <span className="font-mono text-[11px]">
                      HTTP {makeStatusState.httpStatus}
                    </span>
                  )}
                </div>
                {makeStatusState.makeResponse !== null && makeStatusState.makeResponse !== undefined && (
                  <pre className="text-[11px] font-mono bg-white/80 border border-black/10 rounded p-2 overflow-x-auto whitespace-pre-wrap">
                    {typeof makeStatusState.makeResponse === 'string'
                      ? makeStatusState.makeResponse
                      : JSON.stringify(makeStatusState.makeResponse, null, 2)}
                  </pre>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Pending Approvals & Drafts Queue */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <h3 className="text-xs font-semibold text-slate-900">
          Drafts &amp; Pending Approvals Queue ({pendingQueue.length})
        </h3>
        {pendingQueue.length === 0 ? (
          <p className="text-xs text-slate-500">No drafts awaiting approval.</p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {pendingQueue.map((c) => (
              <div key={c.id} className="py-2.5 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-slate-900">
                    {c.headline} · <span className="text-slate-600">{c.selectedMenuItemName}</span>
                  </p>
                  <p className="text-[11px] font-mono text-slate-500">
                    {c.campaignDate} · {c.status} · v{c.version}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectCampaign(c.id)}
                  className="px-3 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer whitespace-nowrap"
                >
                  Inspect
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function CampaignPerformanceSection({
  studio,
  activeCampaign,
  busy,
  onRecordMetrics,
  onRunOptimisation,
}: {
  studio: ContentStudioWorkspaceResponse;
  activeCampaign: DailyCampaignRecommendationRecord | null;
  busy: boolean;
  onRecordMetrics: (payload: {
    dailyCampaignId: number | null;
    channel: string;
    reach: number;
    impressions: number;
    engagement: number;
    shares: number;
    saves: number;
    clicks: number;
    profileVisits: number;
    leads: number;
    conversions: number;
    verifiedAttribution: boolean;
    attributionNote: string;
  }) => Promise<void>;
  onRunOptimisation: () => Promise<void>;
}) {
  const [channel, setChannel] = useState('Instagram');
  const [reach, setReach] = useState(0);
  const [impressions, setImpressions] = useState(0);
  const [engagement, setEngagement] = useState(0);
  const [shares, setShares] = useState(0);
  const [saves, setSaves] = useState(0);
  const [clicks, setClicks] = useState(0);
  const [profileVisits, setProfileVisits] = useState(0);
  const [leads, setLeads] = useState(0);
  const [conversions, setConversions] = useState(0);
  const [verifiedAttribution, setVerifiedAttribution] = useState(false);
  const [attributionNote, setAttributionNote] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onRecordMetrics({
      dailyCampaignId: activeCampaign?.id ?? null,
      channel,
      reach,
      impressions,
      engagement,
      shares,
      saves,
      clicks,
      profileVisits,
      leads,
      conversions,
      verifiedAttribution,
      attributionNote,
    });
  };

  const learning = studio.learningSummary;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-blue-700" />
            <span>Campaign Performance &amp; Closed-Loop AI Learning</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Tracks verified channel metrics and feeds winning dishes, angles, and channels into future Daily Random Campaign weights. Never claims unverified POS revenue attribution.
          </p>
        </div>
        <button
          type="button"
          disabled={busy || studio.performanceRecords.length === 0}
          onClick={onRunOptimisation}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{busy ? 'Analysing Performance...' : 'Run AI Performance Learning'}</span>
        </button>
      </div>

      {/* Record Verified Channel Metrics */}
      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 text-xs">
        <p className="font-semibold text-slate-900">
          Log Actual Channel Metrics{' '}
          {activeCampaign ? `for "${activeCampaign.selectedMenuItemName}"` : '(Select a campaign to link)'}
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">Channel</label>
            <select
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
            >
              <option value="Instagram">Instagram</option>
              <option value="Facebook">Facebook</option>
              <option value="WhatsApp">WhatsApp</option>
              <option value="Google Business">Google Business</option>
            </select>
          </div>
          {[
            { label: 'Reach', val: reach, set: setReach },
            { label: 'Impressions', val: impressions, set: setImpressions },
            { label: 'Engagement', val: engagement, set: setEngagement },
            { label: 'Shares', val: shares, set: setShares },
            { label: 'Saves', val: saves, set: setSaves },
            { label: 'Clicks', val: clicks, set: setClicks },
            { label: 'Profile Visits', val: profileVisits, set: setProfileVisits },
            { label: 'Leads / Replies', val: leads, set: setLeads },
            { label: 'Tracked Redemptions', val: conversions, set: setConversions },
          ].map((f) => (
            <div key={f.label}>
              <label className="block text-[11px] text-slate-600 mb-1">{f.label}</label>
              <input
                type="number"
                min={0}
                value={f.val}
                onChange={(e) => f.set(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md font-mono tabular-nums"
              />
            </div>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={verifiedAttribution}
                onChange={(e) => setVerifiedAttribution(e.target.checked)}
                className="rounded border-slate-300 text-blue-700"
              />
              <span>Verified QR / Promo Code Redemption Attribution</span>
            </label>
            <input
              type="text"
              placeholder="Attribution proof (e.g., Coupon PAANAGAM10)"
              value={attributionNote}
              onChange={(e) => setAttributionNote(e.target.value)}
              className="px-2.5 py-1 border border-slate-300 rounded-md w-64"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-1.5 font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
          >
            Save Performance Record
          </button>
        </div>
      </form>

      {/* AI Learning Summary */}
      {learning && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
          <h3 className="font-semibold text-slate-900">Closed-Loop Learning Insights</h3>
          <p className="text-slate-700">{learning.learningSummary}</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
            <div className="border border-slate-200 rounded-md p-3">
              <p className="font-semibold text-slate-800 mb-1">Top Performing Dishes &amp; Channels</p>
              <p className="text-slate-600">
                Dishes: {learning.bestPerformingMenuItems.join(', ') || 'Pending more data'}
              </p>
              <p className="text-slate-600 mt-1">
                Channels: {learning.bestChannels.join(', ') || 'Pending more data'}
              </p>
            </div>
            <div className="border border-slate-200 rounded-md p-3">
              <p className="font-semibold text-slate-800 mb-1">Winning Angles &amp; Segments</p>
              <p className="text-slate-600">
                Angles: {learning.bestCampaignAngles.join('; ') || 'Pending more data'}
              </p>
              <p className="text-slate-600 mt-1">
                Segments: {learning.responsiveSegments.join(', ') || 'All local diners'}
              </p>
            </div>
            <div className="border border-slate-200 rounded-md p-3">
              <p className="font-semibold text-slate-800 mb-1">Next Campaign Recommendations</p>
              <ul className="list-disc pl-4 space-y-1 text-slate-600">
                {learning.nextRecommendations.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Performance Ledger & Campaign History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h3 className="text-xs font-semibold text-slate-900">
            Recorded Channel Metrics ({studio.performanceRecords.length})
          </h3>
          {studio.performanceRecords.length === 0 ? (
            <p className="text-xs text-slate-500">Zero performance records logged yet.</p>
          ) : (
            <ResponsiveTableContainer>
              <table className="w-full text-left text-xs">
                <thead className="text-[11px] text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-1.5 pr-2 font-medium">Dish / Channel</th>
                    <th className="py-1.5 pr-2 font-medium text-right">Reach</th>
                    <th className="py-1.5 pr-2 font-medium text-right">Engage</th>
                    <th className="py-1.5 pr-2 font-medium text-right">Clicks</th>
                    <th className="py-1.5 font-medium">Attribution</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {studio.performanceRecords.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 pr-2 font-sans">
                        <p className="font-medium text-slate-900">{r.menuItemName}</p>
                        <p className="text-[11px] text-slate-500">{r.channel}</p>
                      </td>
                      <td className="py-2 pr-2 text-right">{r.reach ?? 0}</td>
                      <td className="py-2 pr-2 text-right">{r.engagement ?? 0}</td>
                      <td className="py-2 pr-2 text-right">{r.clicks ?? 0}</td>
                      <td className="py-2 font-sans text-[11px] text-slate-600">
                        {r.verifiedAttribution ? 'Verified Promo/QR' : 'Channel metrics only'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h3 className="text-xs font-semibold text-slate-900">
            Daily Campaign History ({studio.dailyCampaignHistory.length})
          </h3>
          {studio.dailyCampaignHistory.length === 0 ? (
            <p className="text-xs text-slate-500">No daily campaigns generated yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto text-xs">
              {studio.dailyCampaignHistory.map((c) => (
                <div key={c.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium text-slate-900">
                      {c.selectedMenuItemName} — <span className="text-slate-600">{c.objective}</span>
                    </p>
                    <p className="text-[11px] font-mono text-slate-500">
                      {c.campaignDate} · {c.status} · v{c.version}
                    </p>
                  </div>
                  <span className="text-[11px] font-mono text-slate-500 shrink-0">
                    {c.recommendedChannels[0] || 'Instagram'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
