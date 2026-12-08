import React, { useEffect, useState } from 'react';
import {
  apiRequest,
  type ContentStudioWorkspaceResponse,
  type CustomerPainPointRecord,
  type DailyCampaignRecommendationRecord,
  type MenuIntelligenceItemRecord,
  type WorkspaceData,
} from '../../lib/api';
import { CampaignsPlannerView } from './CampaignsAndGovernance';
import {
  MarketingIntelligenceSection,
  MenuIntelligenceSection,
  PainPointIntelligenceSection,
  ReviewFeedbackAnalysisSection,
} from '../content-studio/IntelligenceSections';
import {
  AiCaptionStudioSection,
  ApprovalAndPublishingSection,
  CampaignPerformanceSection,
  CampaignPreviewSection,
  CampaignStrategySection,
  DailyRandomCampaignSection,
  ImageGenerationSection,
  VideoGenerationSection,
} from '../content-studio/CampaignCreationAndLifecycleSections';
import { RtcfEngineSection } from '../content-studio/RtcfEngineSection';
import { PomelliBrandStudioSection } from '../content-studio/PomelliBrandStudioSection';
import {
  Calendar,
  Palette,
  RefreshCw,
  Sparkles,
} from 'lucide-react';

type StudioSectionId =
  | 'pomelli_brand_dna'
  | 'rtcf_engine'
  | 'marketing_intel'
  | 'review_feedback'
  | 'pain_points'
  | 'menu_intel'
  | 'daily_campaign'
  | 'strategy'
  | 'caption_studio'
  | 'image_gen'
  | 'video_gen'
  | 'preview'
  | 'approval_publish'
  | 'performance'
  | 'campaign_calendar';

const WORKFLOW_TABS: Array<{ id: StudioSectionId; step: string; label: string }> = [
  { id: 'pomelli_brand_dna', step: 'DNA', label: 'Google Pomelli Studio' },
  { id: 'rtcf_engine', step: '00', label: 'RTCF SEO + Meta Engine' },
  { id: 'marketing_intel', step: '01', label: 'Marketing Intelligence' },
  { id: 'review_feedback', step: '02', label: 'Review & Feedback Analysis' },
  { id: 'pain_points', step: '03', label: 'Customer Pain Point Intelligence' },
  { id: 'menu_intel', step: '04', label: 'Menu Intelligence' },
  { id: 'daily_campaign', step: '05', label: 'Daily Random Campaign' },
  { id: 'strategy', step: '06', label: 'Campaign Strategy' },
  { id: 'caption_studio', step: '07', label: 'AI Caption Studio' },
  { id: 'image_gen', step: '08', label: 'Image Generation' },
  { id: 'video_gen', step: '09', label: 'Video Generation' },
  { id: 'preview', step: '10', label: 'Campaign Preview' },
  { id: 'approval_publish', step: '11', label: 'Approval & Publishing' },
  { id: 'performance', step: '12', label: 'Campaign Performance' },
];

export function ContentStudioView({
  workspace,
  userRole = 'owner',
  activeTab: controlledTab,
  onTabChange,
  onRefresh,
  onNavigate,
  initialCampaignId,
  onClearInitialCampaign,
  onDraftForCampaign,
}: {
  workspace: WorkspaceData;
  userRole?: 'owner' | 'manager' | 'operator';
  activeTab?: 'studio' | 'campaigns';
  onTabChange?: (tab: 'studio' | 'campaigns') => void;
  onRefresh: () => Promise<void>;
  onNavigate: (moduleId: string) => void;
  initialCampaignId?: number | null;
  onClearInitialCampaign?: () => void;
  onDraftForCampaign?: (campaignId: number) => void;
}) {
  const [section, setSection] = useState<StudioSectionId>(
    controlledTab === 'campaigns' ? 'campaign_calendar' : 'pomelli_brand_dna'
  );
  const [studio, setStudio] = useState<ContentStudioWorkspaceResponse | null>(null);
  const [loadingStudio, setLoadingStudio] = useState(true);
  const [busyAction, setBusyAction] = useState(false);
  const [selectedDailyCampaignId, setSelectedDailyCampaignId] = useState<number | null>(null);
  const [preselectedMenuItemId, setPreselectedMenuItemId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (controlledTab === 'campaigns') {
      setSection('campaign_calendar');
    } else if (controlledTab === 'studio' && section === 'campaign_calendar') {
      setSection('marketing_intel');
    }
  }, [controlledTab]);

  const handleSelectSection = (next: StudioSectionId) => {
    setSection(next);
    if (next === 'campaign_calendar') {
      onTabChange?.('campaigns');
    } else {
      onTabChange?.('studio');
    }
  };

  const loadStudioWorkspace = async () => {
    setLoadingStudio(true);
    try {
      const res = await apiRequest<ContentStudioWorkspaceResponse>(
        `/api/v1/restaurants/${workspace.restaurant.id}/content-studio/workspace`
      );
      setStudio(res);
      setSelectedDailyCampaignId((prev) => {
        if (prev && res.dailyCampaignHistory.some((c) => c.id === prev)) {
          return prev;
        }
        return res.todaysCampaign?.id ?? res.dailyCampaignHistory[0]?.id ?? null;
      });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Unable to load Content Studio intelligence workspace.',
      });
    } finally {
      setLoadingStudio(false);
    }
  };

  useEffect(() => {
    setFeedback(null);
    setSelectedDailyCampaignId(null);
    loadStudioWorkspace();
  }, [workspace.restaurant.id]);

  useEffect(() => {
    if (!initialCampaignId) return;
    const plannerCampaign = workspace.campaigns.find((c) => c.id === initialCampaignId);
    if (plannerCampaign) {
      handleSelectSection('daily_campaign');
      const matchedDish = studio?.menuIntelligence.items.find(
        (m) => m.name.toLowerCase() === String(plannerCampaign.menuItem || '').toLowerCase()
      );
      if (matchedDish) {
        setPreselectedMenuItemId(matchedDish.menuItemId);
      }
      setFeedback({
        type: 'ok',
        text: `Loaded planned campaign "${plannerCampaign.title}". Generate its daily AI campaign package below.`,
      });
      onClearInitialCampaign?.();
    }
  }, [initialCampaignId, studio?.restaurantId]);

  const activeCampaign: DailyCampaignRecommendationRecord | null = studio
    ? studio.dailyCampaignHistory.find((c) => c.id === selectedDailyCampaignId) ||
      studio.todaysCampaign ||
      studio.dailyCampaignHistory[0] ||
      null
    : null;

  const recommendedDish = studio?.menuIntelligence.items.find((i) => i.eligibleForPromotion) || null;
  const topPainPoint =
    studio?.painPointIntelligence.painPoints.find((p) => !p.resolved) ||
    studio?.painPointIntelligence.painPoints[0] ||
    null;

  const restaurantId = workspace.restaurant.id;

  const runAction = async (fn: () => Promise<string>) => {
    setBusyAction(true);
    setFeedback(null);
    try {
      const msg = await fn();
      await Promise.all([loadStudioWorkspace(), onRefresh()]);
      setFeedback({ type: 'ok', text: msg });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Action could not be completed.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">
            Intelligent Content Studio
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Converts verified customer reviews, pain points, read-only POS velocity, and menu intelligence into approval-gated Tamil &amp; English marketing campaigns.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loadingStudio || busyAction}
            onClick={() => loadStudioWorkspace()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingStudio ? 'animate-spin' : ''}`} />
            <span>Refresh Intelligence</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelectSection('pomelli_brand_dna')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap ${
              section === 'pomelli_brand_dna'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            <span>Google Pomelli Studio</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelectSection('rtcf_engine')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap ${
              section === 'rtcf_engine'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>RTCF SEO + Meta</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelectSection('daily_campaign')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Daily Random Campaign</span>
          </button>
          <button
            type="button"
            onClick={() =>
              handleSelectSection(
                section === 'campaign_calendar' ? 'marketing_intel' : 'campaign_calendar'
              )
            }
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap ${
              section === 'campaign_calendar'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Campaign Calendar ({workspace.campaigns.length})</span>
          </button>
        </div>
      </div>

      {/* Executive Summary Strip */}
      {studio && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="bg-white border border-slate-200 rounded-lg p-3.5">
            <p className="text-[11px] font-medium text-slate-500">Today&apos;s Campaign</p>
            {studio.todaysCampaign ? (
              <>
                <p className="text-sm font-semibold text-slate-900 truncate mt-1">
                  {studio.todaysCampaign.selectedMenuItemName}
                </p>
                <p className="text-[11px] font-mono text-blue-700 mt-0.5">
                  {studio.todaysCampaign.status} (v{studio.todaysCampaign.version})
                </p>
              </>
            ) : (
              <button
                type="button"
                onClick={() => handleSelectSection('daily_campaign')}
                className="text-xs font-medium text-blue-700 hover:underline mt-1.5 cursor-pointer"
              >
                Generate Today&apos;s Campaign →
              </button>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-3.5">
            <p className="text-[11px] font-medium text-slate-500">Marketing Intelligence Score</p>
            <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
              {studio.marketingIntelligence.intelligenceScore}/100
            </p>
            <p className="text-[11px] text-slate-500 truncate">
              {studio.marketingIntelligence.sources.filter((s) => s.dataAvailable).length}/
              {studio.marketingIntelligence.sources.length} sources active
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-3.5">
            <p className="text-[11px] font-medium text-slate-500">Customer Sentiment</p>
            {studio.marketingIntelligence.overallSentiment.dataAvailable ? (
              <>
                <p className="text-sm font-semibold text-slate-900 mt-1">
                  {studio.marketingIntelligence.overallSentiment.label}{' '}
                  {studio.marketingIntelligence.overallSentiment.avgRating !== null && (
                    <span className="font-mono tabular-nums text-slate-600">
                      ({studio.marketingIntelligence.overallSentiment.avgRating}★)
                    </span>
                  )}
                </p>
                <p className="text-[11px] font-mono tabular-nums text-emerald-700 mt-0.5">
                  {studio.marketingIntelligence.overallSentiment.positivePct ?? 0}% positive
                </p>
              </>
            ) : (
              <p className="text-xs text-slate-400 mt-1.5">Unavailable (0 reviews)</p>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-3.5">
            <p className="text-[11px] font-medium text-slate-500">Top Customer Pain Point</p>
            {topPainPoint ? (
              <>
                <p className="text-sm font-semibold text-slate-900 truncate mt-1">
                  {topPainPoint.title}
                </p>
                <p className="text-[11px] font-mono text-amber-700 mt-0.5">
                  {topPainPoint.occurrenceCount} mention(s) · {topPainPoint.severity}
                </p>
              </>
            ) : (
              <p className="text-xs text-slate-400 mt-1.5">None flagged yet</p>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-3.5">
            <p className="text-[11px] font-medium text-slate-500">Recommended Menu Item</p>
            {recommendedDish ? (
              <>
                <p className="text-sm font-semibold text-slate-900 truncate mt-1">
                  {recommendedDish.name}
                </p>
                <p className="text-[11px] font-mono text-slate-600 mt-0.5">
                  {recommendedDish.priceDisplay} · {recommendedDish.bestChannel}
                </p>
              </>
            ) : (
              <p className="text-xs text-slate-400 mt-1.5">Add available menu items</p>
            )}
          </div>
        </div>
      )}

      {/* 12-Step Workflow Navigation Tabs */}
      <div className="bg-white border border-slate-200 rounded-lg p-2 overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max">
          {WORKFLOW_TABS.map((tab) => {
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectSection(tab.id)}
                className={`px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <span className={`font-mono text-[10px] ${active ? 'text-blue-300' : 'text-slate-400'}`}>
                  {tab.step}
                </span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-3.5 rounded-md border text-xs ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Active Campaign Selector Bar for Creation & Publishing Tabs */}
      {studio &&
        studio.dailyCampaignHistory.length > 0 &&
        [
          'daily_campaign',
          'strategy',
          'caption_studio',
          'image_gen',
          'video_gen',
          'preview',
          'approval_publish',
          'performance',
        ].includes(section) && (
          <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
            <span className="font-medium text-slate-700">Active Working Campaign Package:</span>
            <select
              value={activeCampaign?.id ?? ''}
              onChange={(e) => setSelectedDailyCampaignId(Number(e.target.value))}
              className="px-3 py-1.5 border border-slate-300 rounded-md bg-white font-medium text-slate-900 max-w-md"
            >
              {studio.dailyCampaignHistory.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.id} · {c.campaignDate} · {c.selectedMenuItemName} ({c.status} v{c.version})
                </option>
              ))}
            </select>
          </div>
        )}

      {/* Main Content View */}
      {section === 'pomelli_brand_dna' ? (
        <PomelliBrandStudioSection
          restaurantId={restaurantId}
          restaurantName={workspace.restaurant.name}
          restaurantWebsite={(workspace.restaurant as any).website || ''}
          menuItems={workspace.menuItems || []}
          recentAssets={workspace.assets || []}
          onAssetCreated={async () => {
            await onRefresh();
          }}
        />
      ) : section === 'rtcf_engine' ? (
        <RtcfEngineSection
          restaurantId={restaurantId}
          restaurantName={workspace.restaurant.name}
          userRole={userRole}
          onRefreshParent={async () => {
            await Promise.all([loadStudioWorkspace(), onRefresh()]);
          }}
          onNavigate={onNavigate}
        />
      ) : section === 'campaign_calendar' ? (
        <CampaignsPlannerView
          workspace={workspace}
          userRole={userRole}
          onRefresh={onRefresh}
          onNavigate={onNavigate}
          onDraftForCampaign={(cid) => {
            onDraftForCampaign?.(cid);
            handleSelectSection('daily_campaign');
          }}
          embedded
        />
      ) : loadingStudio && !studio ? (
        <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-xs text-slate-500">
          Loading Marketing, Review, Pain Point, and Menu Intelligence...
        </div>
      ) : studio ? (
        <>
          {section === 'marketing_intel' && (
            <MarketingIntelligenceSection
              studio={studio}
              onNavigateTab={(t) => handleSelectSection(t as StudioSectionId)}
            />
          )}

          {section === 'review_feedback' && (
            <ReviewFeedbackAnalysisSection
              studio={studio}
              busy={busyAction}
              onRunAnalysis={() =>
                runAction(async () => {
                  await apiRequest(
                    `/api/v1/restaurants/${restaurantId}/content-studio/analyse-reviews-feedback`,
                    { method: 'POST', body: JSON.stringify({}) }
                  );
                  return 'Completed AI Review & Customer Feedback Intelligence analysis.';
                })
              }
            />
          )}

          {section === 'pain_points' && (
            <PainPointIntelligenceSection
              studio={studio}
              userRole={userRole}
              busy={busyAction}
              onRunPainPoints={() =>
                runAction(async () => {
                  await apiRequest(
                    `/api/v1/restaurants/${restaurantId}/content-studio/analyse-pain-points`,
                    { method: 'POST', body: JSON.stringify({}) }
                  );
                  return 'Extracted Customer Pain Points and updated deceptive-claim guardrails.';
                })
              }
              onToggleResolve={(pp: CustomerPainPointRecord) =>
                runAction(async () => {
                  await apiRequest(
                    `/api/v1/restaurants/${restaurantId}/content-studio/pain-points/${pp.id}/resolve`,
                    {
                      method: 'PUT',
                      body: JSON.stringify({ resolved: !pp.resolved }),
                    }
                  );
                  return `Marked "${pp.title}" as ${!pp.resolved ? 'operationally resolved' : 'active'}.`;
                })
              }
            />
          )}

          {section === 'menu_intel' && (
            <MenuIntelligenceSection
              studio={studio}
              busy={busyAction}
              onEnrichMenu={() =>
                runAction(async () => {
                  await apiRequest(
                    `/api/v1/restaurants/${restaurantId}/content-studio/analyse-menu`,
                    { method: 'POST', body: JSON.stringify({}) }
                  );
                  return 'Enriched menu catalogue angles and combo recommendations with AI.';
                })
              }
              onToggleAvailability={(
                item: MenuIntelligenceItemRecord,
                patch: { isAvailable?: boolean; isSeasonal?: boolean }
              ) =>
                runAction(async () => {
                  await apiRequest(
                    `/api/v1/restaurants/${restaurantId}/content-studio/menu-items/${item.menuItemId}/availability`,
                    {
                      method: 'PUT',
                      body: JSON.stringify(patch),
                    }
                  );
                  return `Updated status for "${item.name}".`;
                })
              }
              onSelectDishForCampaign={(menuItemId) => {
                setPreselectedMenuItemId(menuItemId);
                handleSelectSection('daily_campaign');
              }}
            />
          )}

          {section === 'daily_campaign' && (
            <DailyRandomCampaignSection
              studio={studio}
              activeCampaign={activeCampaign}
              userRole={userRole}
              busy={busyAction}
              preselectedMenuItemId={preselectedMenuItemId}
              onSaveCooldown={(days) =>
                runAction(async () => {
                  await apiRequest(
                    `/api/v1/restaurants/${restaurantId}/content-studio/settings`,
                    {
                      method: 'PUT',
                      body: JSON.stringify({ cooldownDays: days }),
                    }
                  );
                  return `Saved ${days}-day campaign anti-repetition cooldown.`;
                })
              }
              onGenerateDailyCampaign={(params) =>
                runAction(async () => {
                  const res = await apiRequest<{ campaign: DailyCampaignRecommendationRecord }>(
                    `/api/v1/restaurants/${restaurantId}/content-studio/daily-campaign/generate`,
                    {
                      method: 'POST',
                      body: JSON.stringify(params),
                    }
                  );
                  setSelectedDailyCampaignId(res.campaign.id);
                  setPreselectedMenuItemId(null);
                  return `Generated Daily Campaign #${res.campaign.id} featuring "${res.campaign.selectedMenuItemName}".`;
                })
              }
              onNavigateTab={(t) => handleSelectSection(t as StudioSectionId)}
            />
          )}

          {section === 'strategy' && (
            <CampaignStrategySection
              activeCampaign={activeCampaign}
              busy={busyAction}
              onGenerateStrategy={(cid) =>
                runAction(async () => {
                  await apiRequest(
                    `/api/v1/restaurants/${restaurantId}/content-studio/campaigns/${cid}/strategy`,
                    { method: 'POST', body: JSON.stringify({}) }
                  );
                  return 'Generated multi-channel campaign strategy and operational guardrails.';
                })
              }
            />
          )}

          {section === 'caption_studio' && (
            <AiCaptionStudioSection
              studio={studio}
              activeCampaign={activeCampaign}
              busy={busyAction}
              onGenerateChannelCaption={async (params) => {
                setBusyAction(true);
                setFeedback(null);
                try {
                  const res = await apiRequest<{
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
                  }>(`/api/v1/restaurants/${restaurantId}/content-studio/caption`, {
                    method: 'POST',
                    body: JSON.stringify(params),
                  });
                  setFeedback({
                    type: 'ok',
                    text: `Generated ${params.channel} Tamil + English copy via ${res.provider || 'AI'}/${res.model || ''}${res.fallbackUsed ? ' (fallback triggered)' : ''}. Click "Save Captions to Campaign" to persist.`,
                  });
                  return res;
                } catch (err: any) {
                  setFeedback({
                    type: 'err',
                    text: err?.message || 'Caption generation failed.',
                  });
                  return null;
                } finally {
                  setBusyAction(false);
                }
              }}
              onSaveCampaignDraft={(cid, patch) =>
                runAction(async () => {
                  await apiRequest(
                    `/api/v1/restaurants/${restaurantId}/content-studio/campaigns/${cid}`,
                    {
                      method: 'PUT',
                      body: JSON.stringify(patch),
                    }
                  );
                  return 'Saved bilingual captions and validated anti-deception guardrails.';
                })
              }
            />
          )}

          {section === 'image_gen' && (
            <ImageGenerationSection
              studio={studio}
              activeCampaign={activeCampaign}
              assets={workspace.assets}
              busy={busyAction}
              onGenerateImage={(params) =>
                runAction(async () => {
                  const res = await apiRequest<{
                    asset: { id: number; generationStatus?: string; modelDisplayName?: string; modelId?: string };
                  }>(
                    `/api/v1/restaurants/${restaurantId}/content-studio/image`,
                    {
                      method: 'POST',
                      body: JSON.stringify(params),
                    }
                  );
                  if (res.asset?.generationStatus === 'processing') {
                    return `Submitted PoYo task (${res.asset.modelDisplayName || res.asset.modelId || 'PoYo'}). Polling for completion...`;
                  }
                  return `Generated visual asset (${res.asset?.modelDisplayName || res.asset?.modelId || 'AI Image'}).`;
                })
              }
              onCheckPoyoStatus={(assetId, dailyCampaignId) =>
                runAction(async () => {
                  const res = await apiRequest<{
                    asset: { id: number; generationStatus?: string; modelDisplayName?: string };
                  }>(
                    `/api/v1/restaurants/${restaurantId}/content-studio/image/${assetId}/status${
                      dailyCampaignId ? `?dailyCampaignId=${dailyCampaignId}` : ''
                    }`
                  );
                  return `PoYo Task Status for Asset #${assetId}: ${res.asset.generationStatus || 'updated'}.`;
                })
              }
            />
          )}

          {section === 'video_gen' && (
            <VideoGenerationSection
              studio={studio}
              activeCampaign={activeCampaign}
              busy={busyAction}
              onGenerateVideo={(params) =>
                runAction(async () => {
                  await apiRequest(
                    `/api/v1/restaurants/${restaurantId}/content-studio/video`,
                    {
                      method: 'POST',
                      body: JSON.stringify(params),
                    }
                  );
                  return 'Generated 4-scene video storyboard and bilingual voiceover script.';
                })
              }
            />
          )}

          {section === 'preview' && (
            <CampaignPreviewSection
              restaurantName={workspace.restaurant.name}
              activeCampaign={activeCampaign}
              assets={workspace.assets}
            />
          )}

          {section === 'approval_publish' && (
            <ApprovalAndPublishingSection
              workspace={workspace}
              studio={studio}
              activeCampaign={activeCampaign}
              userRole={userRole}
              busy={busyAction}
              onSelectCampaign={(id) => setSelectedDailyCampaignId(id)}
              onWorkflowAction={async (cid, payload) => {
                setBusyAction(true);
                setFeedback(null);
                try {
                  const res = await apiRequest<{ campaign: DailyCampaignRecommendationRecord }>(
                    `/api/v1/restaurants/${restaurantId}/content-studio/campaigns/${cid}/workflow`,
                    {
                      method: 'POST',
                      body: JSON.stringify(payload),
                    }
                  );
                  await Promise.all([loadStudioWorkspace(), onRefresh()]);
                  setFeedback({
                    type: 'ok',
                    text: payload.overrideComplianceBlock
                      ? `Campaign #${cid} transitioned to "${res.campaign.status}" with explicit owner compliance override.`
                      : `Campaign #${cid} transitioned to "${res.campaign.status}".`,
                  });
                } catch (err: any) {
                  setFeedback({
                    type: 'err',
                    text: err?.message || 'Action could not be completed.',
                  });
                  if (err?.code === 'COMPLIANCE_VALIDATION_FAILED' || err?.status === 422) {
                    throw err;
                  }
                } finally {
                  setBusyAction(false);
                }
              }}
            />
          )}

          {section === 'performance' && (
            <CampaignPerformanceSection
              studio={studio}
              activeCampaign={activeCampaign}
              busy={busyAction}
              onRecordMetrics={(payload) =>
                runAction(async () => {
                  await apiRequest(
                    `/api/v1/restaurants/${restaurantId}/content-studio/performance`,
                    {
                      method: 'POST',
                      body: JSON.stringify(payload),
                    }
                  );
                  return 'Recorded verified campaign channel metrics.';
                })
              }
              onRunOptimisation={() =>
                runAction(async () => {
                  await apiRequest(
                    `/api/v1/restaurants/${restaurantId}/content-studio/performance/optimise`,
                    { method: 'POST', body: JSON.stringify({}) }
                  );
                  return 'Updated closed-loop AI campaign performance learning weights.';
                })
              }
            />
          )}
        </>
      ) : null}
    </div>
  );
}
