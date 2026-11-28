import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Clock,
  Coffee,
  ExternalLink,
  HelpCircle,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Utensils,
} from 'lucide-react';

interface PublicGeoCoordinates {
  verified: boolean;
  latitude: number | null;
  longitude: number | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  statusLabel: string;
}

interface PublicBusinessIdentity {
  businessName: string;
  tamilName: string;
  displayTitle: string;
  tagline: string;
  streetAddress: string;
  locality: string;
  district: string;
  region: string;
  postalCode: string;
  country: string;
  countryCode: string;
  fullAddress: string;
  tamilAddress: string;
  corridorEn: string;
  corridorTa: string;
  phone: string;
  phoneE164: string;
  whatsappUrl: string;
  plannedOpeningDateIso: string;
  plannedOpeningDisplay: string;
  openingHoursDisplay: string;
  openingHoursContextEn: string;
  openingHoursContextTa: string;
  opens: string;
  closes: string;
  languages: string[];
  websiteUrl: string;
  canonicalUrl: string;
  googleMapsDirectionsUrl: string;
  googleMapsShortUrl: string;
  geoCoordinates: PublicGeoCoordinates;
  logoUrl: string;
}

interface PublicMenuItem {
  id: string;
  name: string;
  tamilName: string;
  sectionKey: 'coffee_and_traditional_drinks' | 'evening_family_snacks';
  sectionTitleEn: string;
  sectionTitleTa: string;
  priceInr: number;
  priceDisplay: string;
  descriptionEn: string;
  descriptionTa: string;
  available: boolean;
  isSignature: boolean;
  imageUrl: string | null;
}

interface BilingualFaqItem {
  id: string;
  category: string;
  questionEn: string;
  questionTa: string;
  answerEn: string;
  answerTa: string;
}

interface PublicLandingPayload {
  ok: boolean;
  canonicalUrl: string;
  homepageUrl: string;
  profile: PublicBusinessIdentity;
  items: PublicMenuItem[];
  faqs: BilingualFaqItem[];
  priceRangeDisplay: string;
  syncedAt: string;
  syncSource: string;
  assets: {
    logo: string;
    heroCoffee: string;
    heritageBeverages: string;
    eveningSnacks: string;
  };
  jsonLd: Record<string, unknown>;
}

interface PublicValayapattyCafePageProps {
  embedded?: boolean;
  onExitPreview?: () => void;
}

type DisplayLanguageMode = 'bilingual' | 'en' | 'ta';
type MenuSectionFilter = 'all' | 'coffee_and_traditional_drinks' | 'evening_family_snacks';

const FALLBACK_ASSETS = {
  logo: '/src/assets/images/restaurant_brand_mark_1794876830447.jpg',
  heroCoffee: '/src/assets/images/paanagam_filter_coffee_hero_1795826513499.jpg',
  heritageBeverages: '/src/assets/images/paanagam_heritage_beverages_1795826515194.jpg',
  eveningSnacks: '/src/assets/images/paanagam_evening_snacks_1795826516995.jpg',
};

export function PublicValayapattyCafePage({
  embedded = false,
  onExitPreview,
}: PublicValayapattyCafePageProps) {
  const [payload, setPayload] = useState<PublicLandingPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [langMode, setLangMode] = useState<DisplayLanguageMode>('bilingual');
  const [sectionFilter, setSectionFilter] = useState<MenuSectionFilter>('all');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch('/api/v1/public/valayapatty-cafe', { headers: { Accept: 'application/json' } })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Unable to load public café page (${res.status})`);
        return (await res.json()) as PublicLandingPayload;
      })
      .then((data) => {
        if (!cancelled) {
          setPayload(data);
          setLoadError(null);
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setLoadError(err?.message || 'Unable to load verified Paanagam Café details.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Inject matching head metadata & validated JSON-LD when viewed as a standalone public page
  useEffect(() => {
    if (embedded || !payload) return;
    const prevTitle = document.title;
    document.title = `${payload.profile.displayTitle} | Valayapatty, Namakkal · Traditional Filter Coffee & Heritage Snacks`;

    let descMeta = document.querySelector('meta[name="description"]') as HTMLMetaElement | null;
    const prevDesc = descMeta?.getAttribute('content') || '';
    if (!descMeta) {
      descMeta = document.createElement('meta');
      descMeta.name = 'description';
      document.head.appendChild(descMeta);
    }
    descMeta.setAttribute(
      'content',
      `${payload.profile.displayTitle} (${payload.profile.tagline}) at ${payload.profile.fullAddress}. Opening ${payload.profile.plannedOpeningDisplay}, daily ${payload.profile.openingHoursDisplay}. Traditional Filter Coffee, Karupatti Coffee, Paanagam & evening snacks.`
    );

    let canonicalLink = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    const prevCanonical = canonicalLink?.getAttribute('href') || null;
    if (!canonicalLink) {
      canonicalLink = document.createElement('link');
      canonicalLink.rel = 'canonical';
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.href = payload.canonicalUrl;

    const scriptId = 'paanagam-valayapatty-jsonld';
    let ldScript = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (!ldScript) {
      ldScript = document.createElement('script');
      ldScript.id = scriptId;
      ldScript.type = 'application/ld+json';
      document.head.appendChild(ldScript);
    }
    ldScript.textContent = JSON.stringify(payload.jsonLd);

    return () => {
      document.title = prevTitle;
      if (descMeta && prevDesc) descMeta.setAttribute('content', prevDesc);
      if (canonicalLink && prevCanonical) canonicalLink.href = prevCanonical;
      const existing = document.getElementById(scriptId);
      if (existing) existing.remove();
    };
  }, [embedded, payload]);

  const filteredItems = useMemo(() => {
    const all = payload?.items || [];
    if (sectionFilter === 'all') return all;
    return all.filter((item) => item.sectionKey === sectionFilter);
  }, [payload, sectionFilter]);

  const beverageItems = useMemo(
    () => filteredItems.filter((item) => item.sectionKey === 'coffee_and_traditional_drinks'),
    [filteredItems]
  );
  const snackItems = useMemo(
    () => filteredItems.filter((item) => item.sectionKey === 'evening_family_snacks'),
    [filteredItems]
  );

  const showEn = langMode === 'bilingual' || langMode === 'en';
  const showTa = langMode === 'bilingual' || langMode === 'ta';

  if (loading) {
    return (
      <div className="min-h-[60vh] bg-[#FFFBF2] dark:bg-[#17100C] flex flex-col items-center justify-center p-8 text-[#6B5142] dark:text-[#D4C2AD] text-sm gap-3">
        <img
          src={FALLBACK_ASSETS.logo}
          alt="Paanagam Café logo"
          referrerPolicy="no-referrer"
          className="w-11 h-11 rounded-lg object-cover border border-[#D6A437]/50"
        />
        <span>Loading Paanagam Café Valayapatty verified directory...</span>
      </div>
    );
  }

  if (loadError || !payload) {
    return (
      <div className="min-h-[50vh] bg-[#FFFBF2] dark:bg-[#17100C] flex items-center justify-center p-8">
        <div className="max-w-md w-full p-6 rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] text-center space-y-3">
          <p className="font-display text-lg font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
            Paanagam Café / பானகம்
          </p>
          <p className="text-sm text-[#6B5142] dark:text-[#D4C2AD]">
            {loadError || 'Unable to load public café details right now.'}
          </p>
          <a
            href="/valayapatty-cafe"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#3B261C] text-[#FFF8E7] text-sm font-medium"
          >
            Open Static Crawler Version
            <ExternalLink className="w-4 h-4" />
          </a>
        </div>
      </div>
    );
  }

  const { profile, faqs } = payload;
  const assets = payload.assets || FALLBACK_ASSETS;
  const formattedSyncTime = new Date(payload.syncedAt).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <div className="min-h-screen bg-[#FFFBF2] dark:bg-[#17100C] text-[#3B261C] dark:text-[#FFF8E7] antialiased">
      {/* 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2]/95 dark:bg-[#17100C]/95 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {embedded && onExitPreview && (
              <button
                type="button"
                onClick={onExitPreview}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B5142] dark:text-[#D4C2AD] hover:text-[#3B261C] dark:hover:text-[#FFF8E7] cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-4 h-4" />
                Back
              </button>
            )}
            <a href="#top" className="flex items-center gap-2.5 min-w-0">
              <img
                src={assets.logo}
                alt="Paanagam Café official emblem"
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-lg object-cover border border-[#D6A437]/60 shrink-0"
              />
              <div className="min-w-0">
                <span className="font-display text-base font-bold tracking-tight text-[#3B261C] dark:text-[#FFF8E7] block leading-tight truncate">
                  Paanagam Café
                </span>
                <span className="text-[11px] text-[#8B4513] dark:text-[#D6A437] block truncate">
                  பானகம் · 96degree.co.in
                </span>
              </div>
            </a>
          </div>

          <nav aria-label="Primary sections" className="hidden md:flex items-center gap-7 text-sm font-medium text-[#5A4235] dark:text-[#D4C2AD]">
            <a href="#location" className="hover:text-[#3B261C] dark:hover:text-[#FFF8E7] whitespace-nowrap transition-colors">
              Location
            </a>
            <a href="#menu" className="hover:text-[#3B261C] dark:hover:text-[#FFF8E7] whitespace-nowrap transition-colors">
              Menu
            </a>
            <a href="#faq" className="hover:text-[#3B261C] dark:hover:text-[#FFF8E7] whitespace-nowrap transition-colors">
              FAQ
            </a>
            <a href="#directions" className="hover:text-[#3B261C] dark:hover:text-[#FFF8E7] whitespace-nowrap transition-colors">
              Directions
            </a>
          </nav>

          <a
            href={profile.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-lg bg-[#3B261C] hover:bg-[#2A1A13] dark:bg-[#D6A437] dark:hover:bg-[#C6952A] text-[#FFF8E7] dark:text-[#17100C] text-xs sm:text-sm font-medium whitespace-nowrap transition-colors"
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            WhatsApp Enquiry
          </a>
        </div>
      </header>

      <main id="top" className="max-w-6xl mx-auto px-4 sm:px-6 pb-20">
        {/* Semantic Breadcrumb & Language Switcher Row */}
        <div className="py-4 border-b border-[#EFE5D2] dark:border-[#2C1E17] flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Breadcrumb" className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
            <ol className="flex items-center gap-2">
              <li>
                <a href="/" className="hover:text-[#3B261C] dark:hover:text-[#FFF8E7] underline-offset-4 hover:underline">
                  96degree.co.in
                </a>
              </li>
              <li aria-hidden="true">/</li>
              <li aria-current="page" className="font-medium text-[#3B261C] dark:text-[#FFF8E7]">
                Valayapatty Café &amp; FAQ
              </li>
            </ol>
          </nav>

          <div className="flex items-center gap-1 bg-[#F5ECD9] dark:bg-[#241812] p-1 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21]">
            {(
              [
                { id: 'bilingual', label: 'Bilingual' },
                { id: 'en', label: 'English' },
                { id: 'ta', label: 'தமிழ்' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLangMode(opt.id)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  langMode === opt.id
                    ? 'bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C]'
                    : 'text-[#5A4235] dark:text-[#D4C2AD] hover:text-[#3B261C] dark:hover:text-[#FFF8E7]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Hero Section — Bilingual Entity & Local Corridor */}
        <section id="location" className="py-10 lg:py-14 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <article className="lg:col-span-6 space-y-5">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#9C5221] dark:text-[#D6A437]">
              Valayapatty, Namakkal · Trichy Road Highway Corridor
            </p>
            <h1 className="font-display text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-[#3B261C] dark:text-[#FFF8E7] leading-[1.15]">
              {profile.displayTitle}
            </h1>
            <p className="font-display text-xl sm:text-2xl text-[#8B4513] dark:text-[#D6A437] font-semibold">
              {profile.tagline}
            </p>

            {showEn && (
              <p className="text-base text-[#4F392C] dark:text-[#E7D8C5] leading-relaxed">
                {profile.corridorEn}
              </p>
            )}
            {showTa && (
              <p className="text-sm sm:text-base text-[#5A4235] dark:text-[#D4C2AD] leading-relaxed">
                {profile.corridorTa}
              </p>
            )}

            <p className="text-xs sm:text-sm font-medium text-[#6B5142] dark:text-[#D4C2AD] pt-1">
              Opening {profile.plannedOpeningDisplay} · Daily {profile.openingHoursDisplay} · {profile.phone}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <a
                href={profile.googleMapsDirectionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-5 py-3 min-h-[44px] rounded-lg bg-[#3B261C] hover:bg-[#2A1A13] dark:bg-[#D6A437] dark:hover:bg-[#C6952A] text-[#FFF8E7] dark:text-[#17100C] text-sm font-medium transition-colors"
              >
                <Navigation className="w-4 h-4" />
                Get Google Maps Directions
              </a>
              <a
                href={`tel:${profile.phoneE164}`}
                className="inline-flex items-center gap-2 px-5 py-3 min-h-[44px] rounded-lg border border-[#D4C2AD] dark:border-[#4A3528] bg-white dark:bg-[#221712] hover:bg-[#F8F0DF] dark:hover:bg-[#2D1F18] text-[#3B261C] dark:text-[#FFF8E7] text-sm font-medium transition-colors"
              >
                <Phone className="w-4 h-4 text-[#9C5221] dark:text-[#D6A437]" />
                Call {profile.phone}
              </a>
            </div>
          </article>

          <div className="lg:col-span-6">
            <figure className="rounded-2xl overflow-hidden border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#2B1B13] shadow-sm">
              <img
                src={assets.heroCoffee}
                alt="Traditional South Indian filter coffee poured in a brass davara tumbler at Paanagam Café Valayapatty"
                referrerPolicy="no-referrer"
                className="w-full aspect-[16/10] object-cover"
              />
              <figcaption className="px-4 py-3 text-xs text-[#E7D8C5] bg-[#241610] flex flex-wrap items-center justify-between gap-2">
                <span>Traditional Brass Davara Filter Coffee · Valayapatty, Namakkal</span>
                <span className="font-mono text-[#D6A437]">{profile.openingHoursDisplay}</span>
              </figcaption>
            </figure>
          </div>
        </section>

        {/* Verified Local Business Entity Facts (<dl> + <address>) */}
        <section
          aria-labelledby="entity-facts-heading"
          className="py-10 border-t border-[#E8DEC8] dark:border-[#3E2B21]"
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-6">
            <div>
              <h2
                id="entity-facts-heading"
                className="font-display text-2xl sm:text-3xl font-bold text-[#3B261C] dark:text-[#FFF8E7]"
              >
                Verified Location &amp; Store Details
              </h2>
              {showTa && (
                <p className="text-sm text-[#6B5142] dark:text-[#D4C2AD] mt-1">
                  அதிகாரப்பூர்வ முகவரி, திறப்பு விழா மற்றும் நேர விவரங்கள்
                </p>
              )}
            </div>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
              Synced via Paanagam Intelligence · {formattedSyncTime}
            </p>
          </div>

          <dl className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            <div className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-2">
              <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#9C5221] dark:text-[#D6A437]">
                <MapPin className="w-4 h-4" />
                Official Address / முகவரி
              </dt>
              <dd className="space-y-1.5">
                <address className="not-italic text-sm font-medium text-[#3B261C] dark:text-[#FFF8E7] leading-relaxed">
                  {profile.fullAddress}
                </address>
                {showTa && (
                  <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] leading-relaxed">
                    {profile.tamilAddress}
                  </p>
                )}
              </dd>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-2">
              <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#9C5221] dark:text-[#D6A437]">
                <Clock className="w-4 h-4" />
                Opening Hours / நேரம்
              </dt>
              <dd className="space-y-1">
                <p className="text-lg font-semibold tabular-nums text-[#3B261C] dark:text-[#FFF8E7]">
                  {profile.openingHoursDisplay}
                </p>
                {showEn && (
                  <p className="text-xs text-[#5A4235] dark:text-[#D4C2AD]">
                    {profile.openingHoursContextEn}
                  </p>
                )}
                {showTa && (
                  <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                    {profile.openingHoursContextTa}
                  </p>
                )}
              </dd>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-2">
              <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#9C5221] dark:text-[#D6A437]">
                <Calendar className="w-4 h-4" />
                Grand Opening &amp; Contact
              </dt>
              <dd className="space-y-1.5 text-sm">
                <p className="font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                  Planned Opening: <span className="tabular-nums">{profile.plannedOpeningDisplay}</span>
                </p>
                <p className="text-xs text-[#5A4235] dark:text-[#D4C2AD]">
                  Phone &amp; WhatsApp:{' '}
                  <a
                    href={`tel:${profile.phoneE164}`}
                    className="font-mono font-medium text-[#8B4513] dark:text-[#D6A437] underline underline-offset-2"
                  >
                    {profile.phone}
                  </a>
                </p>
                <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                  Languages: Tamil &amp; English · Canonical: 96degree.co.in/valayapatty-cafe
                </p>
              </dd>
            </div>
          </dl>

          {/* Directions + Explicit Unverified GeoCoordinates Verification Block */}
          <div
            id="directions"
            className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-5"
          >
            <div className="lg:col-span-7 p-6 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <h3 className="font-display text-lg font-bold text-[#3B261C] dark:text-[#FFF8E7]">
                  Highway Corridor &amp; Directions (Trichy Road, Valayapatty)
                </h3>
                {showEn && (
                  <p className="text-sm text-[#5A4235] dark:text-[#D4C2AD] leading-relaxed">
                    Located directly along Trichy Road on the Salem–Trichy Highway corridor in Valayapatty (PIN 637020), Namakkal district. Easy pit-stop access for early-morning commuters starting at 05:00 and evening family snack visits up to 20:00.
                  </p>
                )}
                {showTa && (
                  <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] leading-relaxed">
                    நாமக்கல் மாவட்டம் வளையப்பட்டி (637020) திருச்சி சாலையில் சேலம்–திருச்சி நெடுஞ்சாலை ஓரத்தில் எளிதில் அணுகும் வகையில் அமைந்துள்ளது.
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <a
                  href={profile.googleMapsDirectionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#3B261C] hover:bg-[#2A1A13] dark:bg-[#D6A437] dark:hover:bg-[#C6952A] text-[#FFF8E7] dark:text-[#17100C] text-xs sm:text-sm font-medium transition-colors"
                >
                  <Navigation className="w-4 h-4" />
                  Open in Google Maps Directions
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <a
                  href={profile.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#D4C2AD] dark:border-[#4A3528] text-xs sm:text-sm font-medium text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#F8F0DF] dark:hover:bg-[#2D1F18] transition-colors"
                >
                  <MessageCircle className="w-4 h-4 text-[#9C5221] dark:text-[#D6A437]" />
                  Ask Directions on WhatsApp
                </a>
              </div>
            </div>

            <div className="lg:col-span-5 p-6 rounded-xl bg-[#FBF4E4] dark:bg-[#221712] border border-[#E3CFA9] dark:border-[#4A3528] space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#8B4513] dark:text-[#D6A437]">
                {profile.geoCoordinates.verified ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                )}
                GeoCoordinates Integrity Notice
              </div>
              {profile.geoCoordinates.verified &&
              profile.geoCoordinates.latitude !== null &&
              profile.geoCoordinates.longitude !== null ? (
                <div className="space-y-1 text-sm text-[#3B261C] dark:text-[#FFF8E7]">
                  <p className="font-mono font-semibold tabular-nums">
                    {profile.geoCoordinates.latitude}, {profile.geoCoordinates.longitude}
                  </p>
                  <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                    Verified by owner ({profile.geoCoordinates.verifiedBy || 'Owner'}) and published to CafeOrCoffeeShop JSON-LD.
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <p className="text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                    GPS Coordinates: Pending Owner Verification
                  </p>
                  <p className="text-xs text-[#5A4235] dark:text-[#D4C2AD] leading-relaxed">
                    Exact latitude and longitude for 3/15 Trichy Road, Valayapatty are intentionally omitted from structured data until physically confirmed by the café owner prior to the 27.12.2026 opening. We never publish guessed coordinates.
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Live Verified Menu & Pricing Showcase */}
        <section
          id="menu"
          aria-labelledby="menu-heading"
          className="py-10 border-t border-[#E8DEC8] dark:border-[#3E2B21] space-y-8"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-widest text-[#9C5221] dark:text-[#D6A437]">
                Live Approved Public Menu · {payload.priceRangeDisplay}
              </p>
              <h2
                id="menu-heading"
                className="font-display text-2xl sm:text-3xl font-bold text-[#3B261C] dark:text-[#FFF8E7]"
              >
                Verified Menu &amp; Current INR Pricing
              </h2>
              {showTa && (
                <p className="text-sm text-[#6B5142] dark:text-[#D4C2AD]">
                  பாரம்பரிய காபி, பானங்கள் மற்றும் மாலை நேர சிற்றுண்டி விலைப்பட்டியல்
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 bg-[#F5ECD9] dark:bg-[#241812] p-1 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21]">
              {(
                [
                  { id: 'all', label: `All (${payload.items.length})` },
                  { id: 'coffee_and_traditional_drinks', label: 'Coffee & Drinks' },
                  { id: 'evening_family_snacks', label: 'Evening Snacks' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSectionFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    sectionFilter === tab.id
                      ? 'bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C]'
                      : 'text-[#5A4235] dark:text-[#D4C2AD] hover:text-[#3B261C] dark:hover:text-[#FFF8E7]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Visual Showcase Strip (2 generated culinary photos) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <figure className="rounded-xl overflow-hidden border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#241610]">
              <img
                src={assets.heritageBeverages}
                alt="Paanagam jaggery drink, Karupatti coffee, Ginger Honey Tea, and Lemon Grass Tea served at Paanagam Café"
                referrerPolicy="no-referrer"
                className="w-full aspect-[16/10] object-cover"
              />
              <figcaption className="px-4 py-3 text-xs text-[#E7D8C5] flex items-center justify-between gap-2">
                <span>Traditional Filter Coffee, Karupatti Coffee, Sukku Coffee &amp; Paanagam</span>
                <span className="text-[#D6A437] font-mono">From ₹20</span>
              </figcaption>
            </figure>

            <figure className="rounded-xl overflow-hidden border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#241610]">
              <img
                src={assets.eveningSnacks}
                alt="Fresh toasted Bun Muska and crispy Pani Puri served for evening family visits at Paanagam Café"
                referrerPolicy="no-referrer"
                className="w-full aspect-[16/10] object-cover"
              />
              <figcaption className="px-4 py-3 text-xs text-[#E7D8C5] flex items-center justify-between gap-2">
                <span>Bun Muska, Pani Puri &amp; Crispy Chicken Pops</span>
                <span className="text-[#D6A437] font-mono">Evening Snacks</span>
              </figcaption>
            </figure>
          </div>

          {/* Coffee & Traditional Drinks Section */}
          {beverageItems.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 border-b border-[#E8DEC8] dark:border-[#3E2B21] pb-2">
                <Coffee className="w-5 h-5 text-[#9C5221] dark:text-[#D6A437]" />
                <h3 className="font-display text-xl font-bold text-[#3B261C] dark:text-[#FFF8E7]">
                  Coffee &amp; Traditional Drinks
                  {showTa && (
                    <span className="text-base font-medium text-[#6B5142] dark:text-[#D4C2AD] ml-2">
                      · காபி மற்றும் பாரம்பரிய பானங்கள்
                    </span>
                  )}
                </h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {beverageItems.map((item) => (
                  <article
                    key={item.id}
                    className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] flex flex-col justify-between gap-2.5"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <h4 className="font-display text-base font-bold text-[#3B261C] dark:text-[#FFF8E7]">
                          {item.name}
                        </h4>
                        {showTa && (
                          <p className="text-sm font-medium text-[#8B4513] dark:text-[#D6A437]">
                            {item.tamilName}
                          </p>
                        )}
                      </div>
                      <span className="font-mono text-lg font-bold tabular-nums text-[#3B261C] dark:text-[#FFF8E7] shrink-0">
                        {item.priceDisplay}
                      </span>
                    </div>
                    {showEn && (
                      <p className="text-sm text-[#5A4235] dark:text-[#D4C2AD] leading-relaxed">
                        {item.descriptionEn}
                      </p>
                    )}
                    {showTa && (
                      <p className="text-xs text-[#6B5142] dark:text-[#C5B19A] leading-relaxed">
                        {item.descriptionTa}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            </div>
          )}

          {/* Evening Family Snacks Section */}
          {snackItems.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 border-b border-[#E8DEC8] dark:border-[#3E2B21] pb-2">
                <Utensils className="w-5 h-5 text-[#9C5221] dark:text-[#D6A437]" />
                <h3 className="font-display text-xl font-bold text-[#3B261C] dark:text-[#FFF8E7]">
                  Evening Family Snacks
                  {showTa && (
                    <span className="text-base font-medium text-[#6B5142] dark:text-[#D4C2AD] ml-2">
                      · மாலை நேர சிற்றுண்டிகள்
                    </span>
                  )}
                </h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {snackItems.map((item) => (
                  <article
                    key={item.id}
                    className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] flex flex-col justify-between gap-2.5"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <h4 className="font-display text-base font-bold text-[#3B261C] dark:text-[#FFF8E7]">
                          {item.name}
                        </h4>
                        {showTa && (
                          <p className="text-sm font-medium text-[#8B4513] dark:text-[#D6A437]">
                            {item.tamilName}
                          </p>
                        )}
                      </div>
                      <span className="font-mono text-lg font-bold tabular-nums text-[#3B261C] dark:text-[#FFF8E7] shrink-0">
                        {item.priceDisplay}
                      </span>
                    </div>
                    {showEn && (
                      <p className="text-sm text-[#5A4235] dark:text-[#D4C2AD] leading-relaxed">
                        {item.descriptionEn}
                      </p>
                    )}
                    {showTa && (
                      <p className="text-xs text-[#6B5142] dark:text-[#C5B19A] leading-relaxed">
                        {item.descriptionTa}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            </div>
          )}

          <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
            Public catalog synced exclusively from approved active menu items via Paanagam Intelligence. Internal recipes, preparation SOPs, and costing records are never exposed publicly.
          </p>
        </section>

        {/* Answer-Engine Optimized Bilingual FAQ Section (All 8 Q&As visible in DOM) */}
        <section
          id="faq"
          aria-labelledby="faq-heading"
          className="py-10 border-t border-[#E8DEC8] dark:border-[#3E2B21] space-y-6"
        >
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#9C5221] dark:text-[#D6A437]">
              Answer-Engine Optimized Bilingual Guide · Tamil &amp; English
            </p>
            <h2
              id="faq-heading"
              className="font-display text-2xl sm:text-3xl font-bold text-[#3B261C] dark:text-[#FFF8E7] flex items-center gap-2.5"
            >
              <HelpCircle className="w-6 h-6 text-[#9C5221] dark:text-[#D6A437] shrink-0" />
              Frequently Asked Questions · அடிக்கடி கேட்கப்படும் கேள்விகள்
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {faqs.map((faq, idx) => (
              <article
                key={faq.id}
                className="p-6 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-3"
              >
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9C5221] dark:text-[#D6A437]">
                    {String(idx + 1).padStart(2, '0')} · {faq.category}
                  </p>
                  {showEn && (
                    <h3 className="font-display text-base font-bold text-[#3B261C] dark:text-[#FFF8E7] leading-snug">
                      {faq.questionEn}
                    </h3>
                  )}
                  {showTa && (
                    <p className="text-sm font-semibold text-[#8B4513] dark:text-[#D6A437] leading-snug">
                      {faq.questionTa}
                    </p>
                  )}
                </div>

                <div className="pt-2 border-t border-[#F1E7D5] dark:border-[#34231B] space-y-2">
                  {showEn && (
                    <p className="text-sm text-[#4F392C] dark:text-[#E7D8C5] leading-relaxed">
                      {faq.answerEn}
                    </p>
                  )}
                  {showTa && (
                    <p className="text-xs sm:text-sm text-[#6B5142] dark:text-[#D4C2AD] leading-relaxed">
                      {faq.answerTa}
                    </p>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>
      </main>

      {/* Clean Editorial Footer */}
      <footer className="border-t border-[#E8DEC8] dark:border-[#3E2B21] bg-[#F8F0DF] dark:bg-[#1E140F]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-[#5A4235] dark:text-[#D4C2AD]">
          <div className="space-y-1">
            <p className="font-display text-sm font-bold text-[#3B261C] dark:text-[#FFF8E7]">
              {profile.displayTitle} — {profile.tagline}
            </p>
            <p>{profile.fullAddress}</p>
            <p>
              Opening {profile.plannedOpeningDisplay} · Daily {profile.openingHoursDisplay} · Phone &amp; WhatsApp {profile.phone}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <a href="/privacy-policy" className="hover:text-[#3B261C] dark:hover:text-[#FFF8E7] underline underline-offset-4">
              Privacy Policy
            </a>
            <a href="/data-deletion" className="hover:text-[#3B261C] dark:hover:text-[#FFF8E7] underline underline-offset-4">
              Data Deletion
            </a>
            <a href="/valayapatty-cafe" className="hover:text-[#3B261C] dark:hover:text-[#FFF8E7] underline underline-offset-4">
              Static Pre-Rendered HTML
            </a>
            <a href="/sitemap.xml" className="hover:text-[#3B261C] dark:hover:text-[#FFF8E7] underline underline-offset-4">
              Sitemap
            </a>
            <a href="/robots.txt" className="hover:text-[#3B261C] dark:hover:text-[#FFF8E7] underline underline-offset-4">
              Crawler Policy
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
