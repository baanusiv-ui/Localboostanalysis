import React, { useState, useEffect } from 'react';
import {
  Search,
  Globe,
  MapPin,
  Bot,
  Building2,
  BarChart2,
  Key,
  CheckSquare,
  HelpCircle,
  Users2,
  Clock,
  Settings as SettingsIcon,
  Sparkles,
  ExternalLink,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  ArrowUpRight,
  ShieldCheck,
  FileText,
  Smartphone,
  Share2,
  Copy,
  Check,
  MessageSquare,
  Navigation,
  Eye,
  CloudUpload,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { PublicValayapattyCafePage } from '../PublicValayapattyCafePage';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

const OFFICIAL_BUSINESS_PROFILE = {
  businessName: 'Paanagam Café',
  tamilName: 'பானகம்',
  tagline: 'காபியும் >< கதையும்',
  address: '3/15 Trichy Road, Valayapatty, Namakkal, Tamil Nadu 637020, India',
  corridor: 'Trichy Road (Salem–Trichy Highway corridor)',
  locality: 'Valayapatty (637020), Namakkal, Tamil Nadu',
  phone: '+91 7871797171',
  email: 'psivakumar1974@gmail.com',
  openingHours: '05:00–20:00',
  languages: ['Tamil', 'English'],
  geoCoordinatesStatus: 'Pending Owner Verification (Omitted from JSON-LD until confirmed)',
  googleMapsUrl:
    'https://www.google.com/maps/dir/?api=1&destination=3%2F15+Trichy+Road%2C+Valayapatty%2C+Namakkal%2C+Tamil+Nadu+637020%2C+India',
};

interface SearchAndAiVisibilityProps {
  restaurantId: number;
  subTab?: string;
}

export function SearchAndAiVisibilityView({ restaurantId, subTab = 'overview' }: SearchAndAiVisibilityProps) {
  const [activeTab, setActiveTab] = useState(subTab);
  const [overview, setOverview] = useState<any>(null);
  const [faqs, setFaqs] = useState<any[]>([]);
  const [schemaData, setSchemaData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [aiTopic, setAiTopic] = useState('Traditional Filter Coffee & Karupatti Coffee on Trichy Road');
  const [aiLang, setAiLang] = useState('English');
  const [generatedContent, setGeneratedContent] = useState<string | null>(null);
  const [generatedSource, setGeneratedSource] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [copiedSchema, setCopiedSchema] = useState(false);
  const [replyDraftFilter, setReplyDraftFilter] = useState<'all' | 'pending'>('all');
  const [syncingLanding, setSyncingLanding] = useState(false);
  const [showLivePreview, setShowLivePreview] = useState(false);
  const [verifiedLatInput, setVerifiedLatInput] = useState('');
  const [verifiedLngInput, setVerifiedLngInput] = useState('');

  useEffect(() => {
    setActiveTab(subTab || 'overview');
  }, [subTab]);

  useEffect(() => {
    loadData();
  }, [restaurantId]);

  const loadData = async () => {
    setLoading(true);
    try {
      const [ovRes, faqRes, schemaRes] = await Promise.all([
        apiRequest<any>(`/api/v1/restaurants/${restaurantId}/geo-seo/overview`),
        apiRequest<any>(`/api/v1/restaurants/${restaurantId}/geo-seo/faqs`),
        apiRequest<any>(`/api/v1/restaurants/${restaurantId}/geo-seo/schema`),
      ]);
      setOverview(ovRes);
      setFaqs(faqRes.faqs || []);
      setSchemaData(schemaRes);
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Failed to load GEO & SEO data.' });
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateContent = async () => {
    setGenerating(true);
    setGeneratedContent(null);
    setGeneratedSource(null);
    setNotice(null);
    try {
      const res = await apiRequest<any>(`/api/v1/restaurants/${restaurantId}/geo-seo/generate-content`, {
        method: 'POST',
        body: JSON.stringify({ topic: aiTopic, language: aiLang }),
      });
      setGeneratedContent(res.content);
      setGeneratedSource(typeof res.source === 'string' ? res.source : null);
      setNotice({ type: 'ok', text: 'Content draft prepared. Review facts and source before publishing.' });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'AI content generation failed.' });
    } finally {
      setGenerating(false);
    }
  };

  const handleCopySchema = () => {
    if (schemaData?.rawSnippet) {
      navigator.clipboard.writeText(schemaData.rawSnippet);
      setCopiedSchema(true);
      setTimeout(() => setCopiedSchema(false), 2500);
      setNotice({ type: 'ok', text: 'JSON-LD schema copied to clipboard successfully.' });
    }
  };

  const handleSyncPublicLanding = async (options?: { clearGeoCoordinates?: boolean }) => {
    setSyncingLanding(true);
    setNotice(null);
    try {
      const payload: Record<string, unknown> = {};
      if (options?.clearGeoCoordinates) {
        payload.clearGeoCoordinates = true;
      } else if (verifiedLatInput.trim() && verifiedLngInput.trim()) {
        const lat = Number(verifiedLatInput.trim());
        const lng = Number(verifiedLngInput.trim());
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          throw new Error('Enter valid numeric latitude and longitude before confirming.');
        }
        payload.verifiedGeoCoordinates = { latitude: lat, longitude: lng };
      }

      const res = await apiRequest<any>(
        `/api/v1/restaurants/${restaurantId}/geo-seo/sync-public-landing`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
      if (options?.clearGeoCoordinates) {
        setVerifiedLatInput('');
        setVerifiedLngInput('');
      }
      await loadData();
      setNotice({
        type: 'ok',
        text: `Synced ${res?.syncedMenuCount ?? 0} verified public menu items to /valayapatty-cafe (${res?.persistedToFirestore ? 'saved to Firebase' : 'live server cache updated'}).`,
      });
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.message || 'Failed to sync public Valayapatty landing page.',
      });
    } finally {
      setSyncingLanding(false);
    }
  };

  const tabs = [
    { id: 'overview', label: 'Overview', icon: Globe },
    { id: 'geo_analysis', label: 'GEO Analysis', icon: Sparkles },
    { id: 'local_seo', label: 'Local SEO', icon: MapPin },
    { id: 'ai_monitoring', label: 'AI Search', icon: Bot },
    { id: 'gbp', label: 'Google Business', icon: Building2 },
    { id: 'search_console', label: 'Search Console', icon: BarChart2 },
    { id: 'keywords', label: 'Keywords', icon: Key },
    { id: 'audit', label: 'Website Audit', icon: CheckSquare },
    { id: 'faq', label: 'FAQ & Content', icon: HelpCircle },
    { id: 'competitors', label: 'Competitors', icon: Users2 },
    { id: 'automation', label: 'Automation', icon: Clock },
    { id: 'settings', label: 'Settings', icon: SettingsIcon },
  ];

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 py-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-[#221712] via-[#3E2B21] to-[#5C3A29] rounded-2xl p-6 text-[#FFF8E7] shadow-lg border border-[#E8DEC8]/20">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#D4AF37]/20 text-[#D4AF37] text-xs font-medium mb-3">
              <Sparkles className="w-3.5 h-3.5" /> SEO · AEO · GEO · AIO
            </div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Paanagam Café (பானகம் — காபியும் &gt;&lt; கதையும்)</h1>
            <p className="text-sm text-[#FFF8E7]/80 mt-1">
              3/15 Trichy Road, Valayapatty, Namakkal, Tamil Nadu 637020 • Regular hours 05:00–20:00 • 96degree.co.in/valayapatty-cafe
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowLivePreview((prev) => !prev)}
              className="inline-flex items-center gap-2 px-3.5 py-2 bg-[#FFF8E7]/15 hover:bg-[#FFF8E7]/25 text-[#FFF8E7] font-medium rounded-xl text-xs sm:text-sm transition-all cursor-pointer"
            >
              <Eye className="w-4 h-4" /> {showLivePreview ? 'Close Preview' : 'Preview /valayapatty-cafe'}
            </button>
            <button
              type="button"
              onClick={() => handleSyncPublicLanding()}
              disabled={syncingLanding}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#D4AF37] hover:bg-[#c29f30] disabled:opacity-60 text-[#17100C] font-semibold rounded-xl text-xs sm:text-sm transition-all shadow-md cursor-pointer"
            >
              <CloudUpload className={`w-4 h-4 ${syncingLanding ? 'animate-pulse' : ''}`} />
              {syncingLanding ? 'Syncing...' : 'Sync to 96degree.co.in'}
            </button>
            <button
              type="button"
              onClick={loadData}
              className="inline-flex items-center gap-2 px-3.5 py-2 bg-[#2A1B14] hover:bg-[#1E130E] text-[#FFF8E7] font-medium rounded-xl text-xs sm:text-sm transition-all cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
        </div>
      </div>

      {showLivePreview && (
        <div className="rounded-2xl overflow-hidden border border-[#E8DEC8] dark:border-[#3E2B21] shadow-lg">
          <PublicValayapattyCafePage
            embedded
            onExitPreview={() => setShowLivePreview(false)}
          />
        </div>
      )}

      {notice && (
        <div className={`p-4 rounded-xl text-sm font-medium border ${notice.type === 'ok' ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 border-emerald-200' : 'bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200 border-rose-250'}`}>
          {notice.text}
        </div>
      )}

      {/* Subtab Navigation Bar */}
      <div className="flex overflow-x-auto gap-2 pb-2 scrollbar-none border-b border-[#E8DEC8] dark:border-[#3E2B21]">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap transition-all ${
                isActive
                  ? 'bg-[#8B4513] text-[#FFF8E7] shadow'
                  : 'bg-[#FFF8E7]/60 dark:bg-[#221712] text-[#4A3525] dark:text-[#D4C5B9] hover:bg-[#8B4513]/10'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Four strategies share the existing tabs and data sources; no duplicate integrations. */}
      {activeTab === 'overview' && (
        <section aria-label="Search and AI optimization strategies" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { title: 'SEO', detail: 'Organic search and local discovery', tab: 'search_console' },
            { title: 'AEO', detail: 'Verified customer answers and FAQs', tab: 'faq' },
            { title: 'GEO', detail: 'Observed AI mentions and citations', tab: 'ai_monitoring' },
            { title: 'AIO', detail: 'Review AI-assisted content; separate Google AI evidence', tab: 'faq' },
          ].map((strategy) => (
            <button key={strategy.title} type="button" onClick={() => setActiveTab(strategy.tab)} className="text-left p-4 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21]">
              <span className="block font-bold text-[#8B4513] dark:text-[#D4AF37]">{strategy.title}</span>
              <span className="block text-sm text-slate-600 dark:text-slate-300 mt-1">{strategy.detail}</span>
            </button>
          ))}
          <p className="sm:col-span-2 lg:col-span-4 text-xs text-slate-500">Missing measurements are unavailable, not zero. Organic search totals are not a dedicated AI Overviews report.</p>
        </section>
      )}

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="bg-[#FFF8E7] dark:bg-[#221712] p-5 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21] shadow-sm">
              <span className="text-xs font-medium text-[#7C5A42]">Internal GEO Readiness Score</span>
              <div className="text-3xl font-bold text-[#8B4513] dark:text-[#D4AF37] mt-2">
                {overview?.geoReadinessScore?.score ?? '—'} <span className="text-sm font-normal text-emerald-600">/ 100</span>
              </div>
              <p className="text-xs text-slate-500 mt-1">Internal schema checklist (not live ranking).</p>
            </div>
            <div className="bg-[#FFF8E7] dark:bg-[#221712] p-5 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21] shadow-sm">
              <span className="text-xs font-medium text-[#7C5A42]">AI Search Impressions</span>
              <div className="text-3xl font-bold text-[#221712] dark:text-[#FFF8E7] mt-2">
                {typeof overview?.metrics?.aiSearchImpressions === 'number'
                  ? overview.metrics.aiSearchImpressions.toLocaleString()
                  : '—'}
              </div>
              <p className="text-xs text-slate-500 mt-1">Dedicated AI-search evidence required; not total Google impressions</p>
            </div>
            <div className="bg-[#FFF8E7] dark:bg-[#221712] p-5 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21] shadow-sm">
              <span className="text-xs font-medium text-[#7C5A42]">Google Maps Corridor Views</span>
              <div className="text-3xl font-bold text-[#221712] dark:text-[#FFF8E7] mt-2">
                {typeof overview?.metrics?.localMapsViews === 'number'
                  ? overview.metrics.localMapsViews.toLocaleString()
                  : '—'}
              </div>
              <p className="text-xs text-slate-500 mt-1">Requires a verified GBP data feed</p>
            </div>
            <div className="bg-[#FFF8E7] dark:bg-[#221712] p-5 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21] shadow-sm">
              <span className="text-xs font-medium text-[#7C5A42]">Google-indexed pages</span>
              <div className="text-3xl font-bold text-[#221712] dark:text-[#FFF8E7] mt-2">
                {typeof overview?.metrics?.indexedPages === 'number'
                  ? overview.metrics.indexedPages
                  : '—'}
              </div>
              <p className="text-xs text-slate-500 mt-1">Requires Google indexing evidence</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-[#FFF8E7] dark:bg-[#221712] p-6 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21]">
              <h3 className="text-lg font-bold text-[#221712] dark:text-[#FFF8E7] mb-4 flex items-center gap-2">
                <Building2 className="w-5 h-5 text-[#8B4513]" /> Hyper-Local Business Identity & Corridor Graph
              </h3>
              <div className="space-y-3 text-sm text-[#4A3525] dark:text-[#D4C5B9]">
                <div className="flex justify-between py-1 border-b border-[#E8DEC8]/50 dark:border-[#3E2B21]">
                  <span className="font-medium">Business Name</span>
                  <span className="font-bold">Paanagam Café / பானகம்</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#E8DEC8]/50 dark:border-[#3E2B21]">
                  <span className="font-medium">Primary Corridor</span>
                  <span className="text-right font-semibold">Trichy Road (NH-44 / Salem–Trichy Highway)</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#E8DEC8]/50 dark:border-[#3E2B21]">
                  <span className="font-medium">Locality & District</span>
                  <span>Valayapatty (637020), Namakkal, TN</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#E8DEC8]/50 dark:border-[#3E2B21]">
                  <span className="font-medium">Phone</span>
                  <span>+91 7871797171</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#E8DEC8]/50 dark:border-[#3E2B21]">
                  <span className="font-medium">Opening status</span>
                  <span className="font-semibold text-[#8B4513]">Confirm with owner</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#E8DEC8]/50 dark:border-[#3E2B21]">
                  <span className="font-medium">Operating Hours</span>
                  <span>05:00–20:00 (Early commuter & evening stop)</span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="font-medium">GPS Coordinates</span>
                  <span className="text-amber-700 font-semibold text-xs">Manual Verification Required</span>
                </div>
              </div>
            </div>

            <div className="bg-[#FFF8E7] dark:bg-[#221712] p-6 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21]">
              <h3 className="text-lg font-bold text-[#221712] dark:text-[#FFF8E7] mb-4 flex items-center gap-2">
                <Share2 className="w-5 h-5 text-[#8B4513]" /> Bilingual Corridor Snippets (AI Extraction Ready)
              </h3>
              <div className="space-y-4 text-xs text-[#4A3525] dark:text-[#D4C5B9]">
                <div className="p-3 bg-white dark:bg-[#17100C] rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21]">
                  <span className="font-bold text-[#8B4513] block mb-1">English Corridor Snippet</span>
                  <p className="italic">"Paanagam Café (பானகம் — காபியும் கதையும்) is situated along the high-traffic Trichy Road corridor in Valayapatty, Namakkal (PIN 637020). Operating daily from 05:00 to 20:00, it is the premier highway stop for authentic brass-davara South Indian filter coffee..."</p>
                </div>
                <div className="p-3 bg-white dark:bg-[#17100C] rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21]">
                  <span className="font-bold text-[#8B4513] block mb-1">Tamil Corridor Snippet (தமிழ்)</span>
                  <p className="italic">"பானகம் காபி நிலையம் (பானகம் — காபியும் கதையும்) நாமக்கல் மாவட்டம் வளையப்பட்டி (PIN 637020) திருச்சி தேசிய நெடுஞ்சாலை ஓரத்தில் அமைந்துள்ளது. தினமும் காலை 5:00 மணி முதல் இரவு 8:00 மணி வரை..."</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: GEO ANALYSIS */}
      {activeTab === 'geo_analysis' && (
        <div className="space-y-6">
          <div className="bg-[#FFF8E7] dark:bg-[#221712] p-6 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21] space-y-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#221712] dark:text-[#FFF8E7]">Hyper-Local Entity & Corridor Graph Analysis</h3>
              <span className="text-xs px-3 py-1 bg-[#8B4513]/10 text-[#8B4513] font-semibold rounded-full">AI Answer Extraction Ready</span>
            </div>
            <p className="text-sm text-[#4A3525] dark:text-[#D4C5B9]">
              Generative Engine Optimization (GEO) maximizes Paanagam Café's citation frequency in AI answer engines (Google AI Overviews, Gemini, ChatGPT, Perplexity) when travelers or locals query highway coffee stops along Trichy Road in Namakkal.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21]">
                <h4 className="font-bold text-sm text-[#8B4513] mb-1">Highway Corridor Salience</h4>
                <p className="text-xs text-slate-600 dark:text-slate-400">Tied directly to Trichy Road (NH-44 corridor) and Valayapatty geography for high-intent commuter queries.</p>
              </div>
              <div className="p-4 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21]">
                <h4 className="font-bold text-sm text-[#8B4513] mb-1">Bilingual Entity Context</h4>
                <p className="text-xs text-slate-600 dark:text-slate-400">Synchronized Tamil (பானகம்) and English terminology ensures exact matching across regional voice and text search.</p>
              </div>
              <div className="p-4 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21]">
                <h4 className="font-bold text-sm text-[#8B4513] mb-1">Strict Data Integrity</h4>
                <p className="text-xs text-slate-600 dark:text-slate-400">Zero fabricated reviews or ratings. Coordinates flagged for manual verification.</p>
              </div>
            </div>
          </div>

          <div className="bg-[#FFF8E7] dark:bg-[#221712] p-6 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21] space-y-4">
            <h3 className="text-lg font-bold text-[#221712] dark:text-[#FFF8E7]">Local Review Keyword & Attribute Extractor</h3>
            <p className="text-sm text-[#4A3525] dark:text-[#D4C5B9]">
              High-value local GEO attributes identified across connected customer feedback channels and competitor rankings:
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(overview?.localAttributes || []).map((attr: any, idx: number) => (
                <div key={idx} className="p-4 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] flex items-center justify-between">
                  <div>
                    <span className="font-bold text-sm text-[#221712] dark:text-[#FFF8E7] block">{attr.attribute}</span>
                    <span className="text-xs text-slate-500">Mentions / Intent Signal: {attr.mentionCount}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">{attr.status}</span>
                    <span className="text-xs font-mono font-bold text-[#8B4513]">{attr.aiRelevance}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: LOCAL SEO */}
      {activeTab === 'local_seo' && (
        <div className="space-y-6">
          {/* Public Valayapatty Landing & Firebase Sync Panel */}
          <div className="bg-[#FFF8E7] dark:bg-[#221712] p-6 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21] space-y-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold text-[#221712] dark:text-[#FFF8E7]">
                  Public Local Landing &amp; FAQ Page (<code className="font-mono text-sm">96degree.co.in/valayapatty-cafe</code>)
                </h3>
                <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-1">
                  Pre-rendered static semantic HTML for search &amp; AI crawlers, synced via Firebase from Paanagam Intelligence with approved public menu items only (SOP recipes &amp; BOMs strictly stripped).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href="/valayapatty-cafe"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-semibold text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#F5ECD9] transition-colors"
                >
                  Open Pre-Rendered HTML <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <a
                  href="/sitemap.xml"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-semibold text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#F5ECD9] transition-colors"
                >
                  sitemap.xml <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <a
                  href="/robots.txt"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-semibold text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#F5ECD9] transition-colors"
                >
                  robots.txt <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21]">
                <span className="text-[#7C5A42] dark:text-[#D4C2AD] block">Synced Public Items</span>
                <span className="text-lg font-bold text-[#3B261C] dark:text-[#FFF8E7] tabular-nums">
                  {overview?.publicLandingSync?.activeMenuItemsCount ?? '—'}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21]">
                <span className="text-[#7C5A42] dark:text-[#D4C2AD] block">Bilingual FAQ Entities</span>
                <span className="text-lg font-bold text-[#3B261C] dark:text-[#FFF8E7] tabular-nums">
                  {overview?.publicLandingSync?.faqsCount ?? '—'}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21]">
                <span className="text-[#7C5A42] dark:text-[#D4C2AD] block">GeoCoordinates Status</span>
                <span className="font-semibold text-amber-700 dark:text-amber-400">
                  {overview?.businessProfile?.geoCoordinates?.verified ? 'Owner Verified' : 'Pending Verification'}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21]">
                <span className="text-[#7C5A42] dark:text-[#D4C2AD] block">Sync Source</span>
                <span className="font-mono font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                  {overview?.publicLandingSync?.syncSource || 'verified_canonical_baseline'}
                </span>
              </div>
            </div>

            {/* Optional Owner GeoCoordinates Confirmation (Never Guessed) */}
            <div className="p-4 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-[#3B261C] dark:text-[#FFF8E7]">
                    Owner GeoCoordinates Confirmation (Optional — Never Guessed)
                  </p>
                  <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                    Leave blank to keep coordinates omitted from JSON-LD until verified on-site at 3/15 Trichy Road, Valayapatty.
                  </p>
                </div>
                {overview?.businessProfile?.geoCoordinates?.verified && (
                  <button
                    type="button"
                    onClick={() => handleSyncPublicLanding({ clearGeoCoordinates: true })}
                    disabled={syncingLanding}
                    className="text-xs font-medium text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                  >
                    Clear Verified Coordinates
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  value={verifiedLatInput}
                  onChange={(e) => setVerifiedLatInput(e.target.value)}
                  placeholder="Verified Latitude (e.g. from on-site GPS)"
                  className="px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#221712] text-xs text-[#221712] dark:text-[#FFF8E7]"
                />
                <input
                  type="text"
                  value={verifiedLngInput}
                  onChange={(e) => setVerifiedLngInput(e.target.value)}
                  placeholder="Verified Longitude (e.g. from on-site GPS)"
                  className="px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#221712] text-xs text-[#221712] dark:text-[#FFF8E7]"
                />
                <button
                  type="button"
                  onClick={() => handleSyncPublicLanding()}
                  disabled={syncingLanding}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#8B4513] hover:bg-[#6f370f] disabled:opacity-60 text-[#FFF8E7] text-xs font-semibold cursor-pointer"
                >
                  <CloudUpload className="w-3.5 h-3.5" />
                  {syncingLanding ? 'Syncing Firebase...' : 'Sync Menu & Publish Snapshot'}
                </button>
              </div>
            </div>
          </div>

          <div className="bg-[#FFF8E7] dark:bg-[#221712] p-6 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21] space-y-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#221712] dark:text-[#FFF8E7]">Automated `CafeOrCoffeeShop` + `FAQPage` JSON-LD Schema Generator</h3>
              <button
                type="button"
                onClick={handleCopySchema}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#8B4513] hover:bg-[#6f370f] text-[#FFF8E7] font-semibold rounded-xl text-xs transition-all shadow cursor-pointer"
              >
                {copiedSchema ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                {copiedSchema ? 'Copied JSON-LD!' : 'Copy JSON-LD Schema'}
              </button>
            </div>
            <p className="text-sm text-[#4A3525] dark:text-[#D4C5B9]">
              Validated structured data combining <code className="font-mono text-xs bg-amber-100 dark:bg-amber-950 px-1.5 py-0.5 rounded">CafeOrCoffeeShop</code>, <code className="font-mono text-xs bg-amber-100 dark:bg-amber-950 px-1.5 py-0.5 rounded">PostalAddress</code>, <code className="font-mono text-xs bg-amber-100 dark:bg-amber-950 px-1.5 py-0.5 rounded">Menu</code>, <code className="font-mono text-xs bg-amber-100 dark:bg-amber-950 px-1.5 py-0.5 rounded">BreadcrumbList</code>, and <code className="font-mono text-xs bg-amber-100 dark:bg-amber-950 px-1.5 py-0.5 rounded">FAQPage</code>. Strictly omits <code className="font-mono text-xs">aggregateRating</code>, <code className="font-mono text-xs">review</code>, and unverified <code className="font-mono text-xs">GeoCoordinates</code>.
            </p>

            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Schema Consistency Checker Status: {schemaData?.consistencyReport?.status || 'Not verified'}
              </div>
              <ul className="list-disc list-inside space-y-0.5 text-slate-700 dark:text-slate-300">
                <li>Name &amp; Address: {schemaData?.consistencyReport?.addressMatch}</li>
                <li>Phone &amp; Hours: {schemaData?.consistencyReport?.hoursMatch}</li>
                <li>Menu Items Synced: {schemaData?.consistencyReport?.menuItemsSynced}</li>
                <li>Coordinates: <strong className="text-amber-700 dark:text-amber-400">{schemaData?.consistencyReport?.coordinatesStatus || 'Pending Owner Verification'}</strong></li>
                <li>Reviews &amp; Ratings: <strong className="text-emerald-700 dark:text-emerald-400">Strictly Omitted</strong> (Zero fabricated review schema)</li>
              </ul>
            </div>

            <pre className="p-4 bg-slate-900 text-emerald-400 font-mono text-xs rounded-xl overflow-x-auto max-h-80">
              {schemaData?.rawSnippet || 'Loading schema generator...'}
            </pre>
          </div>

          <div className="bg-[#FFF8E7] dark:bg-[#221712] p-6 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21] space-y-4">
            <h3 className="text-lg font-bold text-[#221712] dark:text-[#FFF8E7]">Local Citation & Directory Checklist (NAP Consistency)</h3>
            <ResponsiveTableContainer>
              <table className="w-full text-left text-sm text-[#4A3525] dark:text-[#D4C5B9]">
                <thead className="border-b border-[#E8DEC8] dark:border-[#3E2B21] text-xs uppercase text-[#7C5A42]">
                  <tr>
                    <th className="py-3 px-4">Directory / Platform</th>
                    <th className="py-3 px-4">NAP Details</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Last Checked</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8DEC8]/50 dark:divide-[#3E2B21]">
                  {(overview?.directoryChecklist || []).map((dir: any, idx: number) => (
                    <tr key={idx} className="hover:bg-white/40 dark:hover:bg-[#17100C]/40">
                      <td className="py-3 px-4 font-bold">{dir.platform}</td>
                      <td className="py-3 px-4 font-mono text-xs">{dir.nap}</td>
                      <td className="py-3 px-4">
                        <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                          {dir.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500">{dir.lastChecked}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          </div>
        </div>
      )}

      {/* TAB 4: AI MONITORING */}
      {activeTab === 'ai_monitoring' && (
        <div className="bg-[#FFF8E7] dark:bg-[#221712] p-6 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21] space-y-6">
          <h3 className="text-lg font-bold text-[#221712] dark:text-[#FFF8E7]">Local AI Visibility Benchmark & Citation Tracker</h3>
          <p className="text-sm text-[#4A3525] dark:text-[#D4C5B9]">
            Benchmark prompts for AI engines. A mention or citation requires a dated, observed answer; these targets alone are not live monitoring.
          </p>
          <div className="space-y-4">
            {(overview?.aiVisibilityPrompts || []).map((prompt: any) => (
              <div key={prompt.id} className="p-4 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-2">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-sm text-[#221712] dark:text-[#FFF8E7] block">{prompt.promptEn}</span>
                    <span className="text-xs text-slate-500">{prompt.promptTa}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-100 text-indigo-800">{prompt.platform}</span>
                    <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${prompt.mentioned ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>
                      {prompt.mentioned ? 'Mentioned: Yes' : 'Not Yet Verified'}
                    </span>
                  </div>
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400 flex flex-wrap gap-4 pt-2 border-t border-[#E8DEC8]/30 dark:border-[#3E2B21]">
                  <span>Target URL: <a href={prompt.citedUrl} target="_blank" rel="noreferrer" className="text-[#8B4513] underline">{prompt.citedUrl}</a></span>
                  <span>Verification Status: <strong className="text-slate-700 dark:text-slate-300">{prompt.napAccuracy}</strong></span>
                  {prompt.competitors.length > 0 && <span>Competitors Cited: {prompt.competitors.join(', ')}</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: GBP */}
      {activeTab === 'gbp' && (
        <div className="bg-[#FFF8E7] dark:bg-[#221712] p-6 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21] space-y-6">
          <h3 className="text-lg font-bold text-[#221712] dark:text-[#FFF8E7]">Google Business Profile & Bilingual Reply Optimizer</h3>
          <p className="text-sm text-[#4A3525] dark:text-[#D4C5B9]">
            Review business categories, regular and special hours, and AI-generated reply drafts against the verified Google listing.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21]">
              <h4 className="font-bold text-sm text-[#8B4513] mb-1">Primary Category</h4>
              <p className="text-xs text-slate-600 dark:text-slate-400">Verify current primary category against the connected Google listing.</p>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21]">
              <h4 className="font-bold text-sm text-[#8B4513] mb-1">Regular Hours</h4>
              <p className="text-xs text-slate-600 dark:text-slate-400">Regular hours: 05:00–20:00. Confirm special hours separately.</p>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21]">
              <h4 className="font-bold text-sm text-[#8B4513] mb-1">Bilingual Reply Drafts</h4>
              <p className="text-xs text-slate-600 dark:text-slate-400">Pre-approved templates reinforcing neighborhood & brass-davara filter coffee context.</p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: SEARCH CONSOLE */}
      {activeTab === 'search_console' && (
        <div className="bg-[#FFF8E7] dark:bg-[#221712] p-6 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21] space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-bold text-[#221712] dark:text-[#FFF8E7]">Google Search Console — Organic Search</h3>
            <span className="text-xs px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 font-semibold">
              {overview?.metrics?.searchConsoleConnected ? 'PBOS data feed connected' : 'PBOS feed not verified'}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="p-4 bg-white dark:bg-[#17100C] rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21]">
              <span className="text-xs text-slate-500">Total Clicks</span>
              <div className="text-2xl font-bold text-[#8B4513] mt-1">
                {typeof overview?.metrics?.searchConsoleClicks === 'number'
                  ? overview.metrics.searchConsoleClicks.toLocaleString()
                  : '—'}
              </div>
            </div>
            <div className="p-4 bg-white dark:bg-[#17100C] rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21]">
              <span className="text-xs text-slate-500">Total Impressions</span>
              <div className="text-2xl font-bold text-[#221712] dark:text-[#FFF8E7] mt-1">
                {typeof overview?.metrics?.searchConsoleImpressions === 'number'
                  ? overview.metrics.searchConsoleImpressions.toLocaleString()
                  : '—'}
              </div>
            </div>
            <div className="p-4 bg-white dark:bg-[#17100C] rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21]">
              <span className="text-xs text-slate-500">Average CTR</span>
              <div className="text-2xl font-bold text-slate-600 dark:text-slate-300 mt-1">
                {typeof overview?.metrics?.searchConsoleCtr === 'number'
                  ? `${overview.metrics.searchConsoleCtr.toFixed(1)}%`
                  : '—'}
              </div>
            </div>
            <div className="p-4 bg-white dark:bg-[#17100C] rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21]">
              <span className="text-xs text-slate-500">Average Position</span>
              <div className="text-2xl font-bold text-slate-600 dark:text-slate-300 mt-1">
                {typeof overview?.metrics?.searchConsolePosition === 'number'
                  ? overview.metrics.searchConsolePosition.toFixed(1)
                  : '—'}
              </div>
            </div>
          </div>
          {!overview?.metrics?.searchConsoleConnected && (
            <p className="text-xs text-slate-600 dark:text-slate-400">
              No live Google Search Console property data synced yet. Connect Google Search Console for <code className="font-mono">96degree.co.in</code> to populate real clicks, impressions, CTR, and average position.
            </p>
          )}
        </div>
      )}

      {/* TAB 7: KEYWORDS */}
      {activeTab === 'keywords' && (
        <div className="bg-[#FFF8E7] dark:bg-[#221712] p-6 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21] space-y-6">
          <h3 className="text-lg font-bold text-[#221712] dark:text-[#FFF8E7]">Hyper-Local Keyword &amp; Search Intent Matrix</h3>
          {Array.isArray(overview?.metrics?.trackedKeywords) && overview.metrics.trackedKeywords.length > 0 ? (
            <ResponsiveTableContainer>
              <table className="w-full text-left text-sm text-[#4A3525] dark:text-[#D4C5B9]">
                <thead className="border-b border-[#E8DEC8] dark:border-[#3E2B21] text-xs uppercase text-[#7C5A42]">
                  <tr>
                    <th className="py-3 px-4">Keyword</th>
                    <th className="py-3 px-4">Language</th>
                    <th className="py-3 px-4">Intent</th>
                    <th className="py-3 px-4">Position</th>
                    <th className="py-3 px-4">Impressions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8DEC8]/50 dark:divide-[#3E2B21]">
                  {overview.metrics.trackedKeywords.map((row: any, idx: number) => (
                    <tr key={idx} className="hover:bg-white/40 dark:hover:bg-[#17100C]/40">
                      <td className="py-3 px-4 font-bold">{row.kw}</td>
                      <td className="py-3 px-4">{row.lang}</td>
                      <td className="py-3 px-4">{row.intent}</td>
                      <td className="py-3 px-4 font-mono font-bold text-emerald-600">{row.pos}</td>
                      <td className="py-3 px-4">{row.volume}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          ) : (
            <div className="p-6 rounded-xl bg-white dark:bg-[#17100C] border border-dashed border-[#E8DEC8] dark:border-[#3E2B21] text-center text-sm text-slate-600 dark:text-slate-400">
              No live Search Console keyword rankings or search volume records synced yet. Connect Google Search Console to view real query impressions and positions.
            </div>
          )}
        </div>
      )}

      {/* TAB 8: WEBSITE AUDIT */}
      {activeTab === 'audit' && (
        <div className="bg-[#FFF8E7] dark:bg-[#221712] p-6 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21] space-y-6">
          <h3 className="text-lg font-bold text-[#221712] dark:text-[#FFF8E7]">Website Technical SEO &amp; Crawler Policy Audit</h3>
          <div className="space-y-3">
            {[
              { check: 'Semantic HTML & Headings (H1, H2, H3)', status: 'Requires live check', detail: 'Pre-rendered semantic HTML structure on /valayapatty-cafe.' },
              { check: 'XML Sitemap & Robots.txt Crawler Policy', status: 'Requires live check', detail: 'Check deployed crawler rules; access control must protect private data separately.' },
              { check: 'CafeOrCoffeeShop JSON-LD Structured Data', status: 'Requires live check', detail: 'Valid schema with manual verification flag for coordinates and zero fabricated ratings.' },
              { check: 'Mobile Performance & Core Web Vitals', status: 'Pending Live Test', detail: 'Run PageSpeed Insights on 96degree.co.in/valayapatty-cafe after public launch.' },
            ].map((item, idx) => (
              <div key={idx} className="p-4 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] flex items-center justify-between text-sm">
                <div>
                  <span className="font-bold text-[#221712] dark:text-[#FFF8E7] block">{item.check}</span>
                  <span className="text-xs text-slate-500">{item.detail}</span>
                </div>
                <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> {item.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 9: FAQ & CONTENT */}
      {activeTab === 'faq' && (
        <div className="space-y-6">
          <div className="bg-[#FFF8E7] dark:bg-[#221712] p-6 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21] space-y-6">
            <h3 className="text-lg font-bold text-[#221712] dark:text-[#FFF8E7]">AI Content Studio — SEO, AEO, GEO & AIO</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#7C5A42] mb-1">Content Topic / Corridor Focus</label>
                <input
                  type="text"
                  value={aiTopic}
                  onChange={(e) => setAiTopic(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#17100C] text-sm text-[#221712] dark:text-[#FFF8E7]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#7C5A42] mb-1">Language</label>
                <select
                  value={aiLang}
                  onChange={(e) => setAiLang(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#17100C] text-sm text-[#221712] dark:text-[#FFF8E7]"
                >
                  <option value="English">English</option>
                  <option value="Tamil">Tamil (தமிழ்)</option>
                  <option value="Bilingual">Bilingual (Tamil + English)</option>
                  <option value="Hindi">Hindi (हिन्दी)</option>
                </select>
              </div>
            </div>
            <button
              onClick={handleGenerateContent}
              disabled={generating}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#8B4513] hover:bg-[#6f370f] text-[#FFF8E7] font-semibold rounded-xl text-sm transition-all shadow"
            >
              <Sparkles className={`w-4 h-4 ${generating ? 'animate-spin' : ''}`} /> Generate draft for review
            </button>
            {generatedContent && (
              <div className="p-4 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] text-sm whitespace-pre-line text-[#4A3525] dark:text-[#D4C5B9]">
                <p className="mb-2 text-xs font-semibold">Draft only · {generatedSource === 'deterministic-fallback' ? 'Template fallback (not AI-generated)' : generatedSource ? `Source: ${generatedSource}` : 'Source unverified'}</p>
                {generatedContent}
              </div>
            )}
          </div>

          <div className="bg-[#FFF8E7] dark:bg-[#221712] p-6 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21] space-y-4">
            <h3 className="text-lg font-bold text-[#221712] dark:text-[#FFF8E7]">Public FAQ & Answer Optimization (AEO)</h3>
            <div className="space-y-4">
              {faqs.map((faq) => (
                <div key={faq.id} className="p-4 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-2">
                  <div className="font-bold text-sm text-[#8B4513]">{faq.questionEn}</div>
                  <div className="text-xs text-slate-500 font-medium">{faq.questionTa}</div>
                  <p className="text-xs text-[#4A3525] dark:text-[#D4C5B9] pt-1 border-t border-[#E8DEC8]/30 dark:border-[#3E2B21]">
                    {faq.answerEn}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {faq.answerTa}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 10: COMPETITOR ANALYSIS */}
      {activeTab === 'competitors' && (
        <div className="bg-[#FFF8E7] dark:bg-[#221712] p-6 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21] space-y-6">
          <h3 className="text-lg font-bold text-[#221712] dark:text-[#FFF8E7]">Namakkal Highway Corridor Competitor Analysis</h3>
          <p className="text-sm text-[#4A3525] dark:text-[#D4C5B9]">
            Comparison against regional coffee houses along the Trichy Road corridor.
          </p>
          <div className="space-y-3">
            {[
              { name: 'Paanagam Café (Valayapatty)', visibility: 'Entity benchmark', aiRank: 'Not measured', mapsRating: 'Pending verified post-opening reviews', status: 'Optimized' },
              { name: 'Namakkal Highway Coffee Corridor Benchmark', visibility: 'Corridor Baseline', aiRank: 'Not measured', mapsRating: 'Live GBP sync required', status: 'Monitored' },
            ].map((comp, idx) => (
              <div key={idx} className="p-4 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] flex items-center justify-between text-sm">
                <div>
                  <span className="font-bold text-[#221712] dark:text-[#FFF8E7] block">{comp.name}</span>
                  <span className="text-xs text-slate-500">Reviews Status: {comp.mapsRating}</span>
                </div>
                <div className="flex items-center gap-4">
                  <span className="text-xs font-semibold text-[#8B4513]">{comp.visibility}</span>
                  <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">{comp.aiRank}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 11: AUTOMATION */}
      {activeTab === 'automation' && (
        <div className="bg-[#FFF8E7] dark:bg-[#221712] p-6 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21] space-y-6">
          <h3 className="text-lg font-bold text-[#221712] dark:text-[#FFF8E7]">SEO, AEO, GEO & AIO Automation</h3>
          <p className="text-sm text-[#4A3525] dark:text-[#D4C5B9]">
            Proposed native PBOS schedules. Execution is unverified; the separately configured ChatGPT GMB reporting task is not a native PBOS scheduler.
          </p>
          <div className="space-y-3">
            {[
              { task: 'Daily Business Information & NAP Consistency Check', freq: 'Daily @ 02:00 AM IST', status: 'Unverified' },
              { task: 'Daily approved public menu consistency check', freq: 'Daily @ 03:00 AM IST', status: 'Unverified' },
              { task: 'Daily Customer Review Sentiment Analysis', freq: 'Daily @ 04:00 AM IST', status: 'Unverified' },
              { task: 'Weekly Website SEO & Schema Audit', freq: 'Every Monday @ 01:00 AM IST', status: 'Unverified' },
              { task: 'Weekly AI Search Visibility Monitoring', freq: 'Every Monday @ 02:00 AM IST', status: 'Unverified' },
              { task: 'Weekly FAQ Improvement & Keyword Expansion', freq: 'Every Tuesday @ 02:00 AM IST', status: 'Unverified' },
              { task: 'Monthly Search Console & Performance Report', freq: '1st of Every Month', status: 'Unverified' },
              { task: 'Weekly Owner WhatsApp Summary Dispatch', freq: 'Sundays @ 09:00 AM IST', status: 'Unverified' },
            ].map((job, idx) => (
              <div key={idx} className="p-4 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] flex items-center justify-between text-sm">
                <div>
                  <span className="font-bold text-[#221712] dark:text-[#FFF8E7] block">{job.task}</span>
                  <span className="text-xs text-slate-500">Frequency: {job.freq}</span>
                </div>
                <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> {job.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 12: SETTINGS */}
      {activeTab === 'settings' && (
        <div className="bg-[#FFF8E7] dark:bg-[#221712] p-6 rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21] space-y-6">
          <h3 className="text-lg font-bold text-[#221712] dark:text-[#FFF8E7]">SEO & GEO Configuration Settings</h3>
          <div className="space-y-4 text-sm text-[#4A3525] dark:text-[#D4C5B9]">
            <div className="p-4 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] flex items-center justify-between">
              <div>
                <h4 className="font-bold text-[#221712] dark:text-[#FFF8E7]">AI Search Crawler Policy</h4>
                <p className="text-xs text-slate-500">Allow legitimate crawlers (Googlebot, ChatGPT-User, PerplexityBot, OAI-SearchBot).</p>
              </div>
              <span className="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">Allowed</span>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] flex items-center justify-between">
              <div>
                <h4 className="font-bold text-[#221712] dark:text-[#FFF8E7]">Private Data Protection</h4>
                <p className="text-xs text-slate-500">Private data requires server-side authorization. Robots.txt is not access control.</p>
              </div>
              <span className="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">Verify authentication</span>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] flex items-center justify-between">
              <div>
                <h4 className="font-bold text-[#221712] dark:text-[#FFF8E7]">XML Sitemap Auto-Generation</h4>
                <p className="text-xs text-slate-500">Automatically updates sitemap.xml on menu or profile changes.</p>
              </div>
              <span className="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">Enabled</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
