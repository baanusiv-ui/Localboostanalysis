import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  RotateCcw,
} from 'lucide-react';
import type { WorkspaceData } from '../lib/api';

export type SeoChecklistCategory =
  | 'Google Business'
  | 'Local Keywords'
  | 'Reviews'
  | 'Citations & Tracking';

export type SeoChecklistImpact = 'High' | 'Medium';

export type SeoChecklistTargetModule =
  | 'google'
  | 'profile'
  | 'seo'
  | 'reviews'
  | 'studio'
  | 'meta_connections'
  | 'competitors';

export interface SeoChecklistItem {
  id: string;
  title: string;
  description: string;
  category: SeoChecklistCategory;
  impact: SeoChecklistImpact;
  autoCompleted: boolean;
  evidence: string;
  actionLabel: string;
  targetModule: SeoChecklistTargetModule;
}

const CATEGORIES: Array<'All' | SeoChecklistCategory> = [
  'All',
  'Google Business',
  'Local Keywords',
  'Reviews',
  'Citations & Tracking',
];

type StatusFilter = 'all' | 'todo' | 'done';

const STORAGE_KEY_PREFIX = 'localboost_seo_checklist_v1_';

function readManualOverrides(restaurantId: number): Record<string, boolean> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${restaurantId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const sanitized: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'boolean') {
        sanitized[key] = value;
      }
    }
    return sanitized;
  } catch {
    return {};
  }
}

function writeManualOverrides(restaurantId: number, overrides: Record<string, boolean>): void {
  if (typeof window === 'undefined') return;
  try {
    const storageKey = `${STORAGE_KEY_PREFIX}${restaurantId}`;
    if (Object.keys(overrides).length === 0) {
      window.localStorage.removeItem(storageKey);
    } else {
      window.localStorage.setItem(storageKey, JSON.stringify(overrides));
    }
  } catch {
    // Ignore storage quota or private-mode access errors
  }
}

export function deriveSeoChecklistItems(workspace: WorkspaceData): SeoChecklistItem[] {
  const gProfile = workspace.googleProfile;
  const restaurant = workspace.restaurant;
  const locations = Array.isArray(workspace.locations) ? workspace.locations : [];
  const integrations = Array.isArray(workspace.integrations) ? workspace.integrations : [];
  const keywords = Array.isArray(workspace.keywords) ? workspace.keywords : [];
  const reviews = Array.isArray(workspace.reviews) ? workspace.reviews : [];
  const contentItems = Array.isArray(workspace.contentItems) ? workspace.contentItems : [];
  const assets = Array.isArray(workspace.assets) ? workspace.assets : [];
  const menuItems = Array.isArray(workspace.menuItems) ? workspace.menuItems : [];
  const competitors = Array.isArray(workspace.competitors) ? workspace.competitors : [];

  // 1. Verified GBP connection
  const gbpIntegration = integrations.find((i) => i.provider === 'google_business');
  const gbpVerified =
    Boolean(gProfile?.isVerifiedSource) ||
    (gbpIntegration?.status === 'connected' && Boolean(gbpIntegration.lastSyncAt));
  const gbpEvidence = gbpVerified
    ? `Verified GBP synced for ${gProfile?.placeName || restaurant.name}`
    : gProfile
      ? 'Public Maps listing audited · connect Google OAuth2 for full insights'
      : 'Google Business Profile not connected yet';

  // 2. NAP & opening hours consistency
  const primaryLoc = locations.find((l) => l.isPrimary) || locations[0] || null;
  const filledHoursDays = primaryLoc?.openingHours
    ? Object.values(primaryLoc.openingHours).filter((v) => String(v || '').trim().length > 0).length
    : 0;
  const hasAddress = Boolean(primaryLoc?.address?.trim() && primaryLoc?.city?.trim());
  const hasPhone = Boolean(primaryLoc?.phone?.trim());
  const napReady = Boolean(primaryLoc && hasAddress && hasPhone && filledHoursDays >= 5);
  const missingNapParts: string[] = [];
  if (!hasAddress) missingNapParts.push('street address/city');
  if (!hasPhone) missingNapParts.push('phone number');
  if (filledHoursDays < 5) missingNapParts.push(`opening hours (${filledHoursDays}/7 days)`);
  const napEvidence = napReady
    ? `${primaryLoc?.city} address, phone & ${filledHoursDays}/7 days hours configured`
    : primaryLoc
      ? `Missing ${missingNapParts.join(', ')} on primary location`
      : 'No business location configured yet';

  // 3. Official website, categories & brand description
  const hasWebsite = Boolean(restaurant.website?.trim());
  const categoryCount = (restaurant.cuisineCategories || []).filter((c) => c.trim().length > 0).length;
  const descLen = (restaurant.brandDescription || '').trim().length;
  const websiteAndCategoriesReady = hasWebsite && categoryCount >= 2 && descLen >= 40;
  const missingBrandParts: string[] = [];
  if (!hasWebsite) missingBrandParts.push('website URL');
  if (categoryCount < 2) missingBrandParts.push(`${categoryCount}/2 cuisine categories`);
  if (descLen < 40) missingBrandParts.push('brand description');
  const websiteEvidence = websiteAndCategoriesReady
    ? `Website linked · ${categoryCount} cuisine categories · Brand bio ready`
    : `Add ${missingBrandParts.join(', ')} to strengthen category relevance`;

  // 4. Visual assets (photos, logo & cover)
  const activeImages = assets.filter(
    (a) => a.type === 'image' && a.acceptanceStatus !== 'rejected'
  ).length;
  const hasBrandingMedia = Boolean(restaurant.logoUrl?.trim() && restaurant.coverImageUrl?.trim());
  const visualsReady = activeImages >= 3 || hasBrandingMedia;
  const visualsEvidence = visualsReady
    ? `${activeImages} studio photo${activeImages === 1 ? '' : 's'} ready${hasBrandingMedia ? ' · logo & cover set' : ''}`
    : `${activeImages}/3 dish or storefront photos available — fresh visuals lift Maps clicks`;

  // 5. Localized English & Tamil keyword set
  const tamilKeywordCount = keywords.filter((k) => Boolean(k.tamilTerm?.trim())).length;
  const keywordsReady = keywords.length >= 5 && tamilKeywordCount >= 1;
  const keywordsEvidence =
    keywords.length > 0
      ? `${keywords.length} local keyword${keywords.length === 1 ? '' : 's'} tracked · ${tamilKeywordCount} with Tamil terms`
      : 'No local search keywords tracked yet';

  // 6. Regular GBP post updates
  const gbpPosts = contentItems.filter((item) => item.platform.toLowerCase().includes('google'));
  const publishedGbpPosts = gbpPosts.filter((item) => item.approvalStatus === 'published').length;
  const gbpPostsReady = publishedGbpPosts >= 1;
  const gbpPostsEvidence = gbpPostsReady
    ? `${publishedGbpPosts} Google Business update${publishedGbpPosts === 1 ? '' : 's'} published`
    : gbpPosts.length > 0
      ? `${gbpPosts.length} GBP draft${gbpPosts.length === 1 ? '' : 's'} waiting to publish`
      : 'No published Google Business Profile updates detected';

  // 7. Menu catalog with descriptions & Tamil names
  const describedMenuCount = menuItems.filter((m) => (m.description || '').trim().length >= 10).length;
  const tamilMenuCount = menuItems.filter((m) => (m.tamilName || '').trim().length > 0).length;
  const menuSeoReady = menuItems.length >= 5 && describedMenuCount >= 3;
  const menuSeoEvidence =
    menuItems.length > 0
      ? `${menuItems.length} menu item${menuItems.length === 1 ? '' : 's'} · ${describedMenuCount} described · ${tamilMenuCount} Tamil names`
      : 'No menu items added yet — dish names power "near me" food searches';

  // 8. 100% customer review response coverage
  const totalReviews = reviews.length;
  const unrepliedReviews = reviews.filter(
    (r) => r.replyStatus === 'none' || r.replyStatus === 'draft'
  );
  const repliedReviews = totalReviews - unrepliedReviews.length;
  const replyRatePct = totalReviews > 0 ? Math.round((repliedReviews / totalReviews) * 100) : 0;
  const reviewRepliesReady = totalReviews > 0 && unrepliedReviews.length === 0;
  const reviewRepliesEvidence =
    totalReviews === 0
      ? 'No reviews synced yet — collect and sync customer reviews'
      : reviewRepliesReady
        ? `${repliedReviews}/${totalReviews} reviews replied (100%)`
        : `${repliedReviews}/${totalReviews} replied (${replyRatePct}%) · ${unrepliedReviews.length} pending`;

  // 9. Low-rating & complaint resolution
  const openComplaints = unrepliedReviews.filter((r) => r.rating <= 3 || r.complaintFlag);
  const complaintResolutionReady = totalReviews > 0 && openComplaints.length === 0;
  const complaintEvidence =
    totalReviews === 0
      ? 'Awaiting synced reviews to monitor sentiment and complaints'
      : complaintResolutionReady
        ? '0 open low-rating or complaint reviews'
        : `${openComplaints.length} low-rating or complaint review${openComplaints.length === 1 ? '' : 's'} awaiting owner reply`;

  // 10. Omnichannel social citations (Meta Facebook & Instagram)
  const connectedMetaChannels = integrations
    .filter(
      (i) => (i.provider === 'facebook' || i.provider === 'instagram') && i.status === 'connected'
    )
    .map((i) => (i.provider === 'facebook' ? 'Facebook' : 'Instagram'));
  const socialCitationsReady = connectedMetaChannels.length > 0;
  const socialCitationsEvidence = socialCitationsReady
    ? `Connected: ${Array.from(new Set(connectedMetaChannels)).join(', ')}`
    : 'Link Facebook Page & Instagram Business for consistent local citations';

  // 11. Local competitor benchmarking
  const competitorCount = competitors.length;
  const competitorsReady = competitorCount >= 2;
  const competitorsEvidence = competitorsReady
    ? `${competitorCount} nearby competitor${competitorCount === 1 ? '' : 's'} benchmarked`
    : `${competitorCount}/2 nearby competitors tracked — compare ratings & menu keywords`;

  return [
    {
      id: 'gbp-verified-connection',
      title: 'Verify & sync Google Business Profile',
      description:
        'Connect verified Google OAuth2 access so live search views, Maps actions, and listing attributes stay synchronized.',
      category: 'Google Business',
      impact: 'High',
      autoCompleted: gbpVerified,
      evidence: gbpEvidence,
      actionLabel: 'Manage GBP',
      targetModule: 'google',
    },
    {
      id: 'nap-consistency',
      title: 'Keep Name, Address, Phone & hours consistent (NAP)',
      description:
        'Match street address, local phone number, and full weekly operating hours across Google Maps and your website.',
      category: 'Google Business',
      impact: 'High',
      autoCompleted: napReady,
      evidence: napEvidence,
      actionLabel: 'Edit Profile',
      targetModule: 'profile',
    },
    {
      id: 'website-and-categories',
      title: 'Optimize website URL, categories & business bio',
      description:
        'Set at least two accurate cuisine categories, an active website link, and a keyword-rich local description.',
      category: 'Google Business',
      impact: 'High',
      autoCompleted: websiteAndCategoriesReady,
      evidence: websiteEvidence,
      actionLabel: 'Update Brand',
      targetModule: 'profile',
    },
    {
      id: 'gbp-visual-freshness',
      title: 'Upload high-resolution storefront & signature dish photos',
      description:
        'Listings with fresh logo, cover, and signature dish imagery earn higher direction requests and discovery clicks.',
      category: 'Google Business',
      impact: 'Medium',
      autoCompleted: visualsReady,
      evidence: visualsEvidence,
      actionLabel: 'Open Studio',
      targetModule: 'studio',
    },
    {
      id: 'local-keyword-research',
      title: 'Track high-intent English & Tamil local keywords',
      description:
        'Target neighborhood, dish, and Tamil search terms so your business surfaces for local pack queries.',
      category: 'Local Keywords',
      impact: 'High',
      autoCompleted: keywordsReady,
      evidence: keywordsEvidence,
      actionLabel: 'Keywords',
      targetModule: 'seo',
    },
    {
      id: 'weekly-gbp-updates',
      title: 'Publish menu & seasonal updates to Google Business',
      description:
        'Post timely festival specials, combo offers, or new dishes to signal active business presence to Google Search.',
      category: 'Local Keywords',
      impact: 'Medium',
      autoCompleted: gbpPostsReady,
      evidence: gbpPostsEvidence,
      actionLabel: 'Create Post',
      targetModule: 'studio',
    },
    {
      id: 'menu-catalog-seo',
      title: 'Add descriptive menu items with Tamil dish names',
      description:
        'Rich dish names and descriptions help match specific craving searches in Google Maps and local discovery.',
      category: 'Local Keywords',
      impact: 'Medium',
      autoCompleted: menuSeoReady,
      evidence: menuSeoEvidence,
      actionLabel: 'Edit Menu',
      targetModule: 'profile',
    },
    {
      id: 'review-response-velocity',
      title: 'Reply to 100% of customer reviews promptly',
      description:
        'Consistent owner responses naturally reinforce local keywords and improve Google local pack trust signals.',
      category: 'Reviews',
      impact: 'High',
      autoCompleted: reviewRepliesReady,
      evidence: reviewRepliesEvidence,
      actionLabel: 'Reviews',
      targetModule: 'reviews',
    },
    {
      id: 'complaint-resolution',
      title: 'Resolve all low-rating & complaint alerts',
      description:
        'Prioritize 1–3 star reviews with empathetic, owner-approved replies to protect conversion from Maps searches.',
      category: 'Reviews',
      impact: 'High',
      autoCompleted: complaintResolutionReady,
      evidence: complaintEvidence,
      actionLabel: 'Review Alerts',
      targetModule: 'reviews',
    },
    {
      id: 'social-citation-consistency',
      title: 'Link Facebook & Instagram for local citations',
      description:
        'Verified Meta profiles aligned with your business name and neighborhood reinforce entity trust across search.',
      category: 'Citations & Tracking',
      impact: 'Medium',
      autoCompleted: socialCitationsReady,
      evidence: socialCitationsEvidence,
      actionLabel: 'Meta Links',
      targetModule: 'meta_connections',
    },
    {
      id: 'local-competitor-benchmark',
      title: 'Benchmark nearby local competitors',
      description:
        'Track at least two nearby competitors to spot review velocity, rating, and menu positioning opportunities.',
      category: 'Citations & Tracking',
      impact: 'Medium',
      autoCompleted: competitorsReady,
      evidence: competitorsEvidence,
      actionLabel: 'Competitors',
      targetModule: 'competitors',
    },
  ];
}

export interface SeoChecklistProps {
  workspace: WorkspaceData;
  onNavigate?: (moduleId: string) => void;
  currentModule?: string;
}

export function SeoChecklist({
  workspace,
  onNavigate,
  currentModule,
}: SeoChecklistProps) {
  const restaurantId = workspace.restaurant.id;
  const [manualOverrides, setManualOverrides] = useState<Record<string, boolean>>(() =>
    readManualOverrides(restaurantId)
  );
  const [activeCategory, setActiveCategory] = useState<'All' | SeoChecklistCategory>('All');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  useEffect(() => {
    setManualOverrides(readManualOverrides(restaurantId));
  }, [restaurantId]);

  const baseItems = useMemo(() => deriveSeoChecklistItems(workspace), [workspace]);

  const itemsWithState = useMemo(
    () =>
      baseItems.map((item) => {
        const hasOverride = Object.prototype.hasOwnProperty.call(manualOverrides, item.id);
        const completed = hasOverride ? manualOverrides[item.id] : item.autoCompleted;
        const completionMode: 'auto' | 'manual' | 'revisit' | 'open' = hasOverride
          ? manualOverrides[item.id]
            ? 'manual'
            : 'revisit'
          : item.autoCompleted
            ? 'auto'
            : 'open';
        return {
          ...item,
          completed,
          completionMode,
        };
      }),
    [baseItems, manualOverrides]
  );

  const completedCount = useMemo(
    () => itemsWithState.filter((item) => item.completed).length,
    [itemsWithState]
  );
  const totalCount = itemsWithState.length;
  const completionPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const highImpactRemaining = useMemo(
    () => itemsWithState.filter((item) => !item.completed && item.impact === 'High').length,
    [itemsWithState]
  );

  const filteredItems = useMemo(() => {
    return itemsWithState.filter((item) => {
      if (activeCategory !== 'All' && item.category !== activeCategory) return false;
      if (statusFilter === 'todo' && item.completed) return false;
      if (statusFilter === 'done' && !item.completed) return false;
      return true;
    });
  }, [itemsWithState, activeCategory, statusFilter]);

  const manualOverrideCount = Object.keys(manualOverrides).length;

  const toggleItem = (itemId: string, autoCompleted: boolean, currentCompleted: boolean) => {
    const nextCompleted = !currentCompleted;
    setManualOverrides((prev) => {
      const next = { ...prev };
      if (nextCompleted === autoCompleted) {
        delete next[itemId];
      } else {
        next[itemId] = nextCompleted;
      }
      writeManualOverrides(restaurantId, next);
      return next;
    });
  };

  const resetManualChecks = () => {
    setManualOverrides({});
    writeManualOverrides(restaurantId, {});
  };

  const handleStepAction = (targetModule: SeoChecklistTargetModule) => {
    if (currentModule && targetModule === currentModule) {
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }
    onNavigate?.(targetModule);
  };

  return (
    <section
      aria-label="Local SEO Growth Checklist"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      {/* Header & Progress Bar */}
      <div className="p-5 border-b border-slate-200 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2 className="text-sm font-semibold text-slate-900">
              SEO Checklist
            </h2>
            <p className="text-xs text-slate-500">
              Actionable steps for local search growth · auto-verified from your workspace with manual checkoffs
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="text-right">
              <p className="font-mono tabular-nums text-sm font-semibold text-slate-900">
                {completedCount}/{totalCount} · {completionPct}%
              </p>
              <p className="text-[11px] text-slate-500">
                {highImpactRemaining > 0
                  ? `${highImpactRemaining} high-impact left`
                  : 'All high-impact steps done'}
              </p>
            </div>
            {manualOverrideCount > 0 && (
              <button
                type="button"
                onClick={resetManualChecks}
                title="Restore automatic workspace verification"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Clean Progress Track */}
        <div
          className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden"
          role="progressbar"
          aria-valuenow={completionPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="SEO checklist completion percentage"
        >
          <div
            className="h-full bg-emerald-600 transition-all duration-300"
            style={{ width: `${completionPct}%` }}
          />
        </div>

        {/* Category & Status Controls */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 pt-0.5">
          <div
            className="flex flex-wrap items-center gap-1"
            role="tablist"
            aria-label="Filter SEO checklist by category"
          >
            {CATEGORIES.map((category) => {
              const isSelected = activeCategory === category;
              const categoryTotal =
                category === 'All'
                  ? itemsWithState.length
                  : itemsWithState.filter((i) => i.category === category).length;
              const categoryDone =
                category === 'All'
                  ? completedCount
                  : itemsWithState.filter((i) => i.category === category && i.completed).length;

              return (
                <button
                  key={category}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveCategory(category)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <span>{category}</span>
                  <span
                    className={`ml-1.5 font-mono tabular-nums text-[11px] ${
                      isSelected ? 'text-slate-300' : 'text-slate-400'
                    }`}
                  >
                    {categoryDone}/{categoryTotal}
                  </span>
                </button>
              );
            })}
          </div>

          <div
            className="inline-flex items-center border border-slate-200 rounded-md p-0.5 bg-slate-50 self-start lg:self-auto shrink-0"
            role="group"
            aria-label="Filter SEO checklist by completion status"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'todo', label: 'To Do' },
                { id: 'done', label: 'Done' },
              ] as const
            ).map((option) => {
              const active = statusFilter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatusFilter(option.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Actionable Checklist Rows */}
      {filteredItems.length === 0 ? (
        <div className="p-8 text-center space-y-2">
          <p className="text-sm font-medium text-slate-900">
            {statusFilter === 'todo'
              ? 'All checklist steps in this category are complete.'
              : 'No steps match the current filter.'}
          </p>
          <p className="text-xs text-slate-500">
            Switch categories or view all items to review completed local SEO milestones.
          </p>
          <button
            type="button"
            onClick={() => {
              setActiveCategory('All');
              setStatusFilter('all');
            }}
            className="mt-2 inline-flex items-center px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap"
          >
            Show All Steps
          </button>
        </div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {filteredItems.map((item) => {
            const impactClass =
              item.impact === 'High' ? 'text-amber-700 font-medium' : 'text-slate-500';
            const statusText =
              item.completionMode === 'auto'
                ? 'Auto-verified'
                : item.completionMode === 'manual'
                  ? 'Marked complete'
                  : item.completionMode === 'revisit'
                    ? 'Marked to revisit'
                    : 'Action needed';

            return (
              <li
                key={item.id}
                className="px-5 py-3.5 flex items-start justify-between gap-4 hover:bg-slate-50/70 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={item.completed}
                    aria-label={`Mark "${item.title}" as ${item.completed ? 'incomplete' : 'complete'}`}
                    onClick={() => toggleItem(item.id, item.autoCompleted, item.completed)}
                    className="group w-11 h-11 -m-3 flex items-center justify-center shrink-0 cursor-pointer focus:outline-none"
                  >
                    <span
                      aria-hidden="true"
                      className={`w-4 h-4 rounded border flex items-center justify-center transition-colors group-focus-visible:ring-2 group-focus-visible:ring-slate-400 ${
                        item.completed
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-white border-slate-300 group-hover:border-slate-500'
                      }`}
                    >
                      {item.completed && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                  </button>

                  <div className="min-w-0 flex-1 space-y-1">
                    <p
                      className={`text-xs font-medium leading-snug ${
                        item.completed ? 'line-through text-slate-500' : 'text-slate-900'
                      }`}
                    >
                      {item.title}
                    </p>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {item.description}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                      <span className="text-slate-700 font-medium">{item.evidence}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className={impactClass}>{item.impact} Impact</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          item.completed ? 'text-emerald-700 font-medium' : 'text-slate-500'
                        }
                      >
                        {statusText}
                      </span>
                    </div>
                  </div>
                </div>

                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => handleStepAction(item.targetModule)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 hover:text-slate-900 rounded-md cursor-pointer whitespace-nowrap shrink-0 self-start"
                  >
                    <span>{item.actionLabel}</span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
