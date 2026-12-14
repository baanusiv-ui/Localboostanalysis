import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Loader2,
  Palette,
  RefreshCw,
  Save,
  Sparkles,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { apiRequest, type AssetItem, type MenuItem } from '../../lib/api';

export interface BusinessDnaProfile {
  brandName: string;
  websiteUrl: string;
  tagline: string;
  brandSummary: string;
  toneOfVoice: string[];
  tamilVoiceGuidance: string;
  valuePropositions: string[];
  targetAudience: string[];
  colorPalette: {
    primary: string;
    secondary: string;
    accent: string;
    surface: string;
    text: string;
  };
  typography: {
    displayFont: string;
    bodyFont: string;
    styleNotes: string;
  };
  photographyStyle: string;
  heroDishes: string[];
  sourceNote: string;
  updatedAt: string;
}

export interface PomelliCampaignConcept {
  id: string;
  title: string;
  objective: string;
  platform: string;
  aspectRatio: '1:1' | '3:4' | '4:3' | '9:16' | '16:9';
  headline: string;
  subheadline: string;
  ctaText: string;
  captionEnglish: string;
  captionTamil: string;
  hashtags: string[];
  visualStyleNotes: string;
  imagePrompt: string;
}

const OBJECTIVES = [
  'Dine-In Bookings',
  'Takeaway Orders',
  'Festival Promo',
  'New Dish Launch',
  'Brand Awareness',
] as const;

const PLATFORMS = [
  'Instagram',
  'Facebook',
  'WhatsApp Status',
  'Google Business',
] as const;

const ASPECT_RATIOS: Array<{ value: '1:1' | '3:4' | '4:3' | '9:16' | '16:9'; label: string }> = [
  { value: '1:1', label: '1:1 Feed' },
  { value: '3:4', label: '3:4 Portrait' },
  { value: '9:16', label: '9:16 Story / Reel' },
  { value: '16:9', label: '16:9 Banner' },
];

const PALETTE_SLOTS: Array<{
  key: keyof BusinessDnaProfile['colorPalette'];
  label: string;
}> = [
  { key: 'primary', label: 'Primary' },
  { key: 'secondary', label: 'Secondary' },
  { key: 'accent', label: 'Accent' },
  { key: 'surface', label: 'Surface' },
  { key: 'text', label: 'Ink / Text' },
];

const DEFAULT_POMELLI_URL = 'https://labs.google.com/pomelli';

export function PomelliBrandStudioSection({
  restaurantId,
  restaurantName,
  restaurantWebsite,
  menuItems,
  recentAssets,
  onAssetCreated,
}: {
  restaurantId: number;
  restaurantName: string;
  restaurantWebsite?: string | null;
  menuItems: MenuItem[];
  recentAssets: AssetItem[];
  onAssetCreated: () => Promise<void>;
}) {
  const [loadingDna, setLoadingDna] = useState(true);
  const [extractingDna, setExtractingDna] = useState(false);
  const [savingDna, setSavingDna] = useState(false);
  const [generatingCampaigns, setGeneratingCampaigns] = useState(false);
  const [renderingPhoto, setRenderingPhoto] = useState(false);

  const [dna, setDna] = useState<BusinessDnaProfile | null>(null);
  const [externalBrief, setExternalBrief] = useState<string>('');
  const [pomelliWebUrl, setPomelliWebUrl] = useState<string>(DEFAULT_POMELLI_URL);

  const [websiteUrl, setWebsiteUrl] = useState<string>(restaurantWebsite || '');
  const [additionalNotes, setAdditionalNotes] = useState<string>('');

  // Step 2 state
  const [objective, setObjective] = useState<string>(OBJECTIVES[0]);
  const [platform, setPlatform] = useState<string>(PLATFORMS[0]);
  const [aspectRatio, setAspectRatio] = useState<'1:1' | '3:4' | '4:3' | '9:16' | '16:9'>('1:1');
  const [focusDish, setFocusDish] = useState<string>('');
  const [customBrief, setCustomBrief] = useState<string>('');
  const [concepts, setConcepts] = useState<PomelliCampaignConcept[]>([]);
  const [captionLangByConcept, setCaptionLangByConcept] = useState<Record<string, 'en' | 'ta'>>({});

  // Step 3 state
  const [photoshootPrompt, setPhotoshootPrompt] = useState<string>('');
  const [photoshootRatio, setPhotoshootRatio] = useState<'1:1' | '3:4' | '4:3' | '9:16' | '16:9'>('1:1');
  const [referenceImageDataUrl, setReferenceImageDataUrl] = useState<string | null>(null);
  const [referenceFileName, setReferenceFileName] = useState<string>('');
  const [sessionAssets, setSessionAssets] = useState<AssetItem[]>([]);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    type: 'ok' | 'warn' | 'err';
    text: string;
    billingUrl?: string;
  } | null>(null);

  const photoshootSectionRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingDna(true);
    setStatusNotice(null);
    apiRequest<{
      dna: BusinessDnaProfile | null;
      externalBrief: string | null;
      pomelliWebUrl: string;
    }>(`/api/v1/restaurants/${restaurantId}/pomelli/brand-dna`)
      .then((res) => {
        if (!active) return;
        setDna(res.dna);
        setExternalBrief(res.externalBrief || '');
        if (res.pomelliWebUrl) setPomelliWebUrl(res.pomelliWebUrl);
        if (res.dna?.websiteUrl) {
          setWebsiteUrl(res.dna.websiteUrl);
        } else if (restaurantWebsite) {
          setWebsiteUrl(restaurantWebsite);
        }
      })
      .catch((err: any) => {
        if (!active) return;
        setStatusNotice({
          type: 'err',
          text: err?.message || 'Unable to load saved Business DNA.',
        });
      })
      .finally(() => {
        if (active) setLoadingDna(false);
      });

    return () => {
      active = false;
    };
  }, [restaurantId, restaurantWebsite]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      setStatusNotice({
        type: 'err',
        text: 'Clipboard access was blocked by the browser.',
      });
    }
  };

  const handleExtractDna = async (e: React.FormEvent) => {
    e.preventDefault();
    setExtractingDna(true);
    setStatusNotice(null);
    try {
      const res = await apiRequest<{
        dna: BusinessDnaProfile;
        websiteScanned: boolean;
        scanWarning: string | null;
        externalBrief: string;
        pomelliWebUrl: string;
      }>(`/api/v1/restaurants/${restaurantId}/pomelli/brand-dna/extract`, {
        method: 'POST',
        body: JSON.stringify({
          websiteUrl: websiteUrl.trim(),
          additionalNotes: additionalNotes.trim(),
        }),
      });
      setDna(res.dna);
      setExternalBrief(res.externalBrief || '');
      if (res.pomelliWebUrl) setPomelliWebUrl(res.pomelliWebUrl);
      if (res.scanWarning) {
        setStatusNotice({
          type: 'warn',
          text: `Business DNA generated from your restaurant profile & menu. Website note: ${res.scanWarning}`,
        });
      } else {
        setStatusNotice({
          type: 'ok',
          text: res.websiteScanned
            ? `Extracted Business DNA from ${res.dna.websiteUrl} and your menu catalog.`
            : `Synthesized Business DNA for ${res.dna.brandName} from your restaurant profile & menu.`,
        });
      }
    } catch (err: any) {
      const rawText = String(err?.message || 'Business DNA extraction failed.');
      const isBillingErr =
        err?.code === 'GEMINI_CREDITS_DEPLETED' ||
        err?.code === 'GEMINI_QUOTA_EXCEEDED' ||
        /prepayment credits|credits are depleted|ai\.studio\/projects/i.test(rawText);
      setStatusNotice({
        type: 'err',
        text: rawText,
        ...(isBillingErr ? { billingUrl: 'https://ai.studio/projects' } : {}),
      });
    } finally {
      setExtractingDna(false);
    }
  };

  const handleSaveDna = async () => {
    if (!dna) return;
    setSavingDna(true);
    setStatusNotice(null);
    try {
      const res = await apiRequest<{
        dna: BusinessDnaProfile;
        externalBrief: string;
      }>(`/api/v1/restaurants/${restaurantId}/pomelli/brand-dna`, {
        method: 'PUT',
        body: JSON.stringify({ dna }),
      });
      setDna(res.dna);
      setExternalBrief(res.externalBrief || '');
      setStatusNotice({
        type: 'ok',
        text: 'Saved Business DNA changes. All new campaigns and photoshoots will use this identity.',
      });
    } catch (err: any) {
      setStatusNotice({
        type: 'err',
        text: err?.message || 'Could not save Business DNA profile.',
      });
    } finally {
      setSavingDna(false);
    }
  };

  const handleGenerateCampaigns = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dna) {
      setStatusNotice({
        type: 'warn',
        text: 'Extract or build your Business DNA in Step 01 first.',
      });
      return;
    }
    setGeneratingCampaigns(true);
    setStatusNotice(null);
    try {
      const res = await apiRequest<{ concepts: PomelliCampaignConcept[] }>(
        `/api/v1/restaurants/${restaurantId}/pomelli/campaigns`,
        {
          method: 'POST',
          body: JSON.stringify({
            dna,
            objective,
            platform,
            aspectRatio,
            focusDish: focusDish.trim() || undefined,
            customBrief: customBrief.trim() || undefined,
          }),
        }
      );
      setConcepts(res.concepts || []);
      if (res.concepts?.[0]?.imagePrompt && !photoshootPrompt) {
        setPhotoshootPrompt(res.concepts[0].imagePrompt);
        setPhotoshootRatio(res.concepts[0].aspectRatio);
      }
      setStatusNotice({
        type: 'ok',
        text: `Generated ${res.concepts.length} on-brand ${platform} concepts anchored to ${dna.brandName}'s Business DNA.`,
      });
    } catch (err: any) {
      const rawText = String(err?.message || 'Failed to generate on-brand campaign concepts.');
      const isBillingErr =
        err?.code === 'GEMINI_CREDITS_DEPLETED' ||
        err?.code === 'GEMINI_QUOTA_EXCEEDED' ||
        /prepayment credits|credits are depleted|ai\.studio\/projects/i.test(rawText);
      setStatusNotice({
        type: 'err',
        text: rawText,
        ...(isBillingErr ? { billingUrl: 'https://ai.studio/projects' } : {}),
      });
    } finally {
      setGeneratingCampaigns(false);
    }
  };

  const handleSendConceptToPhotoshoot = (concept: PomelliCampaignConcept) => {
    const paletteHint = dna
      ? ` Brand palette accents: ${dna.colorPalette.primary}, ${dna.colorPalette.accent}, surface ${dna.colorPalette.surface}.`
      : '';
    setPhotoshootPrompt(`${concept.imagePrompt}${paletteHint}`.trim());
    setPhotoshootRatio(concept.aspectRatio);
    photoshootSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleUploadReferenceImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
      setStatusNotice({
        type: 'err',
        text: 'Please upload a PNG, JPEG, or WebP dish photo.',
      });
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setStatusNotice({
        type: 'err',
        text: 'Dish reference photo must be 4 MB or smaller.',
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : null;
      if (result) {
        setReferenceImageDataUrl(result);
        setReferenceFileName(file.name);
        if (!photoshootPrompt.trim()) {
          const style = dna?.photographyStyle || 'warm editorial hospitality daylight, crisp natural shadows';
          setPhotoshootPrompt(
            `Transform this dish photo into a studio-lit, appetizing editorial food photograph for ${restaurantName}. ${style}. Keep the authentic dish recognizable with clean tabletop styling and subtle brand palette accents.`
          );
        }
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRenderPhotoshoot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!photoshootPrompt.trim()) {
      setStatusNotice({
        type: 'warn',
        text: 'Enter an art-direction prompt or select a campaign concept above.',
      });
      return;
    }
    setRenderingPhoto(true);
    setStatusNotice(null);
    try {
      const res = await apiRequest<{ asset: AssetItem }>(
        `/api/v1/restaurants/${restaurantId}/pomelli/photoshoot`,
        {
          method: 'POST',
          body: JSON.stringify({
            prompt: photoshootPrompt.trim(),
            aspectRatio: photoshootRatio,
            referenceImageDataUrl: referenceImageDataUrl || undefined,
          }),
        }
      );
      if (res.asset) {
        setSessionAssets((prev) => [res.asset, ...prev]);
        await onAssetCreated();
      }
      setStatusNotice({
        type: 'ok',
        text: 'Rendered on-brand AI photoshoot visual and saved it to your Content Studio asset library.',
      });
    } catch (err: any) {
      const rawText = String(err?.message || 'AI photoshoot rendering failed.');
      const isBillingErr =
        err?.code === 'GEMINI_CREDITS_DEPLETED' ||
        err?.code === 'GEMINI_QUOTA_EXCEEDED' ||
        /prepayment credits|credits are depleted|ai\.studio\/projects/i.test(rawText);
      setStatusNotice({
        type: 'err',
        text: rawText,
        ...(isBillingErr ? { billingUrl: 'https://ai.studio/projects' } : {}),
      });
    } finally {
      setRenderingPhoto(false);
    }
  };

  const updateDnaField = <K extends keyof BusinessDnaProfile>(key: K, value: BusinessDnaProfile[K]) => {
    setDna((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const updatePaletteColor = (slot: keyof BusinessDnaProfile['colorPalette'], hex: string) => {
    setDna((prev) =>
      prev
        ? {
            ...prev,
            colorPalette: {
              ...prev.colorPalette,
              [slot]: hex.toUpperCase(),
            },
          }
        : prev
    );
  };

  const pomelliLibraryAssets = [
    ...sessionAssets,
    ...recentAssets.filter(
      (a) =>
        !sessionAssets.some((s) => s.id === a.id) &&
        (String((a as any).source || '') === 'pomelli_brand_studio' ||
          String(a.modelDisplayName || '').toLowerCase().includes('pomelli'))
    ),
  ].slice(0, 6);

  return (
    <div className="space-y-6">
      {/* Studio Header & Google Labs Pomelli Companion Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-lg font-semibold tracking-tight text-slate-900">
              Google Pomelli Brand DNA Studio
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Business DNA Extraction · On-Brand Bilingual Campaigns · AI Food Photoshoot · Native Gemini Workflow + Google Labs Companion
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={!externalBrief}
              onClick={() => copyText('brief', externalBrief)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
            >
              {copiedId === 'brief' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span>DNA Brief Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Brand DNA Brief</span>
                </>
              )}
            </button>
            <a
              href={pomelliWebUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-slate-900 text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <span>Open Google Labs Pomelli</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
        <p className="text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
          Google Labs Pomelli does not yet expose a public REST API. This workspace runs Pomelli&apos;s full 3-step Business DNA, on-brand social campaign, and AI Photoshoot pipeline natively on your Gemini backend—and lets you copy your Business DNA brief directly into{' '}
          <span className="font-mono text-slate-700">labs.google.com/pomelli</span> anytime.
        </p>
      </div>

      {/* Inline Status Notice */}
      {statusNotice && (
        <div
          className={`p-3.5 rounded-md border text-xs flex items-start justify-between gap-3 ${
            statusNotice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : statusNotice.type === 'warn'
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <div className="space-y-1.5 min-w-0">
            <p className="leading-relaxed">{statusNotice.text}</p>
            {statusNotice.billingUrl && (
              <a
                href={statusNotice.billingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium underline underline-offset-2 text-red-900 hover:text-red-950"
              >
                <span>Manage Project &amp; Billing in AI Studio</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            aria-label="Dismiss message"
            className="w-11 h-11 -my-2 -mr-2 inline-flex items-center justify-center text-current opacity-60 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* STEP 01: Business DNA Extraction & Editor */}
      <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="p-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
            <div>
              <p className="text-[11px] font-mono uppercase tracking-wider text-slate-400">Step 01</p>
              <h4 className="text-sm font-semibold text-slate-900">
                Business DNA Profile · {restaurantName}
              </h4>
            </div>
            {dna && (
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                Updated {new Date(dna.updatedAt).toLocaleString()}
              </span>
            )}
          </div>

          <form onSubmit={handleExtractDna} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Restaurant Website URL (optional)
              </label>
              <div className="relative">
                <Globe className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  placeholder="https://paanagam.in"
                  className="w-full pl-8 pr-3 py-2 text-xs border border-slate-300 rounded-md bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
            </div>
            <div className="md:col-span-4">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Creative Direction / Vibe Notes (optional)
              </label>
              <input
                type="text"
                value={additionalNotes}
                onChange={(e) => setAdditionalNotes(e.target.value)}
                placeholder="e.g. Authentic Tamil heritage, brass & banana leaf warmth"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
            <div className="md:col-span-3">
              <button
                type="submit"
                disabled={extractingDna}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {extractingDna ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Scanning Brand DNA...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{dna ? 'Re-Extract Business DNA' : 'Extract Business DNA'}</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>

        {loadingDna ? (
          <div className="p-8 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading saved Business DNA profile...</span>
          </div>
        ) : !dna ? (
          <div className="p-8 text-center">
            <Palette className="w-6 h-6 text-slate-400 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-800">No Business DNA extracted yet</p>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              Enter your website URL above—or leave it blank to synthesize directly from {restaurantName}&apos;s profile and menu items—then click Extract Business DNA.
            </p>
          </div>
        ) : (
          <div className="p-5 space-y-5">
            {/* Color Palette Strip */}
            <div>
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-xs font-medium text-slate-700">Brand Color Palette</span>
                <span className="text-[11px] text-slate-500">{dna.sourceNote}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {PALETTE_SLOTS.map(({ key, label }) => {
                  const hex = dna.colorPalette[key];
                  return (
                    <div key={key} className="border border-slate-200 rounded-md p-2.5 bg-white">
                      <div
                        className="h-10 w-full rounded border border-slate-200/80 mb-2"
                        style={{ backgroundColor: hex }}
                      />
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[11px] font-medium text-slate-600">{label}</span>
                        <input
                          type="color"
                          value={hex}
                          onChange={(e) => updatePaletteColor(key, e.target.value)}
                          className="w-5 h-5 border-0 p-0 bg-transparent cursor-pointer"
                          aria-label={`${label} color picker`}
                        />
                      </div>
                      <input
                        type="text"
                        value={hex}
                        onChange={(e) => updatePaletteColor(key, e.target.value)}
                        className="mt-1 w-full text-[11px] font-mono tabular-nums text-slate-800 border border-slate-200 rounded px-1.5 py-0.5 focus:outline-none focus:border-blue-600"
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Brand Voice, Tagline, Typography & Photography Direction */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tagline</label>
                  <input
                    type="text"
                    value={dna.tagline}
                    onChange={(e) => updateDnaField('tagline', e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Brand Summary</label>
                  <textarea
                    rows={3}
                    value={dna.brandSummary}
                    onChange={(e) => updateDnaField('brandSummary', e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md text-slate-900"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Display Font</label>
                    <input
                      type="text"
                      value={dna.typography.displayFont}
                      onChange={(e) =>
                        updateDnaField('typography', {
                          ...dna.typography,
                          displayFont: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Body Font</label>
                    <input
                      type="text"
                      value={dna.typography.bodyFont}
                      onChange={(e) =>
                        updateDnaField('typography', {
                          ...dna.typography,
                          bodyFont: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md text-slate-900"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tone of Voice (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={dna.toneOfVoice.join(', ')}
                    onChange={(e) =>
                      updateDnaField(
                        'toneOfVoice',
                        e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean)
                      )
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tamil / Tanglish Voice Guidance
                  </label>
                  <input
                    type="text"
                    value={dna.tamilVoiceGuidance}
                    onChange={(e) => updateDnaField('tamilVoiceGuidance', e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Food Photography Art Direction
                  </label>
                  <textarea
                    rows={3}
                    value={dna.photographyStyle}
                    onChange={(e) => updateDnaField('photographyStyle', e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md text-slate-900"
                  />
                </div>
              </div>
            </div>

            {/* Quiet Metadata Footer + Save Action */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-3 border-t border-slate-100">
              <div className="text-xs text-slate-500 min-w-0 truncate">
                {dna.heroDishes.length > 0 && (
                  <span>Hero Dishes: {dna.heroDishes.join(' · ')}</span>
                )}
              </div>
              <button
                type="button"
                disabled={savingDna}
                onClick={handleSaveDna}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-900 bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                {savingDna ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Brand DNA</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* STEP 02: On-Brand Campaign Generator */}
      <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="p-5">
          <p className="text-[11px] font-mono uppercase tracking-wider text-slate-400">Step 02</p>
          <h4 className="text-sm font-semibold text-slate-900">
            On-Brand Social Campaign Concepts
          </h4>
          <p className="text-xs text-slate-500 mt-0.5">
            Generate 3 campaign concepts strictly locked to your saved Business DNA palette, voice, and bilingual Tamil/English copy.
          </p>

          <form onSubmit={handleGenerateCampaigns} className="mt-4 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Campaign Objective</label>
                <select
                  value={objective}
                  onChange={(e) => setObjective(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white text-slate-900"
                >
                  {OBJECTIVES.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Channel / Platform</label>
                <select
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white text-slate-900"
                >
                  {PLATFORMS.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Aspect Ratio</label>
                <select
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value as any)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white text-slate-900"
                >
                  {ASPECT_RATIOS.map((ratio) => (
                    <option key={ratio.value} value={ratio.value}>
                      {ratio.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-4">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Spotlight Dish (optional)
                </label>
                {menuItems.length > 0 ? (
                  <select
                    value={focusDish}
                    onChange={(e) => setFocusDish(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white text-slate-900"
                  >
                    <option value="">Any signature menu item</option>
                    {menuItems.map((m) => (
                      <option key={m.id} value={m.name}>
                        {m.name} {m.category ? `· ${m.category}` : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={focusDish}
                    onChange={(e) => setFocusDish(e.target.value)}
                    placeholder="e.g. Traditional Panagam / Filter Coffee"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md text-slate-900"
                  />
                )}
              </div>
              <div className="md:col-span-5">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Offer or Seasonal Brief (optional)
                </label>
                <input
                  type="text"
                  value={customBrief}
                  onChange={(e) => setCustomBrief(e.target.value)}
                  placeholder="e.g. Weekend family combo 4 PM – 8 PM, fresh summer coolers"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md text-slate-900"
                />
              </div>
              <div className="md:col-span-3">
                <button
                  type="submit"
                  disabled={generatingCampaigns || !dna}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-45 cursor-pointer whitespace-nowrap"
                >
                  {generatingCampaigns ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Generating Concepts...</span>
                    </>
                  ) : (
                    <>
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>Generate 3 Concepts</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>

        {concepts.length > 0 && (
          <div className="p-5 grid grid-cols-1 lg:grid-cols-3 gap-4">
            {concepts.map((concept, idx) => {
              const activeLang = captionLangByConcept[concept.id] || 'en';
              const activeCaption = activeLang === 'ta' ? concept.captionTamil : concept.captionEnglish;
              const palette = dna?.colorPalette || {
                primary: '#0F5132',
                secondary: '#92400E',
                accent: '#D97706',
                surface: '#FAF8F5',
                text: '#0F172A',
              };
              const fullCopyPayload = `${concept.headline}\n${activeCaption}\n\n${concept.hashtags.join(' ')}`;

              return (
                <div
                  key={concept.id}
                  className="border border-slate-200 rounded-lg overflow-hidden flex flex-col bg-white"
                >
                  {/* Live On-Brand Creative Mockup Preview */}
                  <div
                    className="p-5 flex flex-col justify-between min-h-[188px]"
                    style={{
                      backgroundColor: idx === 1 ? palette.primary : palette.surface,
                      color: idx === 1 ? '#FFFFFF' : palette.text,
                      borderBottom: '1px solid #E2E8F0',
                    }}
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider opacity-80">
                      <span>{dna?.brandName || restaurantName}</span>
                      <span>
                        {concept.platform} · {concept.aspectRatio}
                      </span>
                    </div>
                    <div className="my-4">
                      <p
                        className="text-lg font-semibold leading-snug tracking-tight"
                        style={{ color: idx === 1 ? '#FFFFFF' : palette.primary }}
                      >
                        {concept.headline}
                      </p>
                      <p className="text-xs mt-1.5 opacity-85 leading-relaxed">
                        {concept.subheadline}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="inline-block px-2.5 py-1 rounded text-[11px] font-medium"
                        style={{
                          backgroundColor: idx === 1 ? palette.accent : palette.primary,
                          color: '#FFFFFF',
                        }}
                      >
                        {concept.ctaText}
                      </span>
                      <span className="text-[10px] font-mono opacity-75">
                        Concept 0{idx + 1}
                      </span>
                    </div>
                  </div>

                  {/* Copy & Actions */}
                  <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <h5 className="text-xs font-semibold text-slate-900 truncate">
                          {concept.title}
                        </h5>
                        <div className="inline-flex border border-slate-200 rounded text-[11px] shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setCaptionLangByConcept((prev) => ({ ...prev, [concept.id]: 'en' }))
                            }
                            className={`px-2 py-0.5 cursor-pointer ${
                              activeLang === 'en'
                                ? 'bg-slate-900 text-white'
                                : 'text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            EN
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setCaptionLangByConcept((prev) => ({ ...prev, [concept.id]: 'ta' }))
                            }
                            className={`px-2 py-0.5 cursor-pointer ${
                              activeLang === 'ta'
                                ? 'bg-slate-900 text-white'
                                : 'text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            தமிழ்
                          </button>
                        </div>
                      </div>

                      <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">
                        {activeCaption}
                      </p>

                      {concept.hashtags.length > 0 && (
                        <p className="text-[11px] text-blue-700 leading-relaxed">
                          {concept.hashtags
                            .map((h) => (h.startsWith('#') ? h : `#${h}`))
                            .join(' ')}
                        </p>
                      )}

                      <p className="text-[11px] text-slate-500 pt-2 border-t border-slate-100">
                        {concept.visualStyleNotes}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => copyText(concept.id, fullCopyPayload)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                      >
                        {copiedId === concept.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy Post</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSendConceptToPhotoshoot(concept)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-slate-900 text-white hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>Render Visual</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* STEP 03: AI Food Photoshoot & Visual Asset Renderer */}
      <div
        ref={photoshootSectionRef}
        className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200"
      >
        <div className="p-5">
          <p className="text-[11px] font-mono uppercase tracking-wider text-slate-400">Step 03</p>
          <h4 className="text-sm font-semibold text-slate-900">
            AI Food Photoshoot & Studio Asset Renderer
          </h4>
          <p className="text-xs text-slate-500 mt-0.5">
            Upload a casual phone dish photo to transform it into studio lighting—or render a brand-locked creative directly from your campaign prompt.
          </p>

          <form onSubmit={handleRenderPhotoshoot} className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Optional Reference Dish Photo Upload */}
            <div className="lg:col-span-4 space-y-2">
              <label className="block text-xs font-medium text-slate-700">
                Reference Dish Photo (optional)
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleUploadReferenceImage}
                className="hidden"
              />
              {referenceImageDataUrl ? (
                <div className="relative border border-slate-200 rounded-md overflow-hidden bg-slate-50">
                  <img
                    src={referenceImageDataUrl}
                    alt="Uploaded dish reference"
                    className="w-full h-44 object-cover"
                  />
                  <div className="p-2 flex items-center justify-between gap-2 bg-white border-t border-slate-200">
                    <span className="text-[11px] text-slate-600 truncate">{referenceFileName}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setReferenceImageDataUrl(null);
                        setReferenceFileName('');
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="text-[11px] font-medium text-red-600 hover:underline cursor-pointer shrink-0"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full h-44 border border-dashed border-slate-300 rounded-md flex flex-col items-center justify-center gap-1.5 text-xs text-slate-500 hover:border-blue-500 hover:text-blue-700 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <Upload className="w-5 h-5" />
                  <span className="font-medium">Upload Dish Photo</span>
                  <span className="text-[11px] text-slate-400">PNG, JPG, WebP · Max 4 MB</span>
                </button>
              )}
            </div>

            {/* Prompt + Aspect Ratio + Render Action */}
            <div className="lg:col-span-8 flex flex-col justify-between space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Photoshoot Art-Direction Prompt
                  </label>
                  {dna && (
                    <button
                      type="button"
                      onClick={() =>
                        setPhotoshootPrompt(
                          `Editorial hospitality food photography for ${dna.brandName}. ${dna.photographyStyle}. Subtle brand color accents (${dna.colorPalette.primary}, ${dna.colorPalette.accent}) on a clean ${dna.colorPalette.surface} setting. Crisp natural lighting, shallow depth of field, no watermarked text.`
                        )
                      }
                      className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer"
                    >
                      Fill from Business DNA
                    </button>
                  )}
                </div>
                <textarea
                  rows={5}
                  value={photoshootPrompt}
                  onChange={(e) => setPhotoshootPrompt(e.target.value)}
                  placeholder="Describe the dish, plating, lighting, tabletop surface, and mood—or click 'Render Visual' on any campaign concept above..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md text-slate-900 leading-relaxed"
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-center gap-2">
                  <label className="text-xs font-medium text-slate-700 whitespace-nowrap">
                    Output Ratio:
                  </label>
                  <select
                    value={photoshootRatio}
                    onChange={(e) => setPhotoshootRatio(e.target.value as any)}
                    className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-900"
                  >
                    {ASPECT_RATIOS.map((ratio) => (
                      <option key={ratio.value} value={ratio.value}>
                        {ratio.label}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={renderingPhoto}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {renderingPhoto ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Rendering Studio Asset...</span>
                    </>
                  ) : (
                    <>
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>Generate On-Brand Visual</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>

        {/* Rendered Photoshoot Gallery */}
        <div className="p-5">
          <div className="flex items-center justify-between mb-3">
            <h5 className="text-xs font-semibold text-slate-900">
              Pomelli Studio Visual Gallery ({pomelliLibraryAssets.length})
            </h5>
            <button
              type="button"
              onClick={() => onAssetCreated()}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Sync Library</span>
            </button>
          </div>

          {pomelliLibraryAssets.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">
              Rendered studio visuals will appear here and save automatically to your Content Studio asset library.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {pomelliLibraryAssets.map((asset) => (
                <div
                  key={asset.id}
                  className="border border-slate-200 rounded-lg overflow-hidden bg-white flex flex-col"
                >
                  <div className="aspect-square bg-slate-100 overflow-hidden">
                    <img
                      src={asset.dataUrl}
                      alt={asset.promptUsed || 'Pomelli studio visual'}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                    <p className="text-[11px] text-slate-600 line-clamp-2">{asset.promptUsed}</p>
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px]">
                      <span className="font-mono tabular-nums text-slate-500">
                        {asset.aspectRatio || '1:1'} · #{asset.id}
                      </span>
                      <a
                        href={asset.dataUrl}
                        download={`pomelli-studio-${asset.id}.png`}
                        className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline whitespace-nowrap"
                      >
                        <Download className="w-3 h-3" />
                        <span>Download</span>
                      </a>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
