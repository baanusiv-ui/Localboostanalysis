import { useEffect, useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { auth, googleAuthProvider, parseGoogleOAuthError } from '../lib/firebase';
import {
  ArrowRight,
  Clock,
  ExternalLink,
  MapPin,
  MessageCircle,
  Navigation,
  ShieldCheck,
} from 'lucide-react';

interface PublicPreviewItem {
  id: string;
  name: string;
  tamilName: string;
  priceDisplay: string;
  descriptionEn: string;
}

interface PublicPreviewFaq {
  id: string;
  questionEn: string;
  questionTa: string;
  answerEn: string;
}

const DEFAULT_PUBLIC_MENU_PREVIEW: PublicPreviewItem[] = [
  {
    id: 'traditional-filter-coffee',
    name: 'Traditional Filter Coffee',
    tamilName: 'பாரம்பரிய பில்டர் காபி',
    priceDisplay: '₹20',
    descriptionEn: 'Fresh brass-filter decoction with hot milk served in a brass davara tumbler.',
  },
  {
    id: 'karupatti-coffee',
    name: 'Karupatti Coffee',
    tamilName: 'கருப்பட்டி காபி',
    priceDisplay: '₹30',
    descriptionEn: 'South Indian coffee decoction sweetened with pure palm jaggery.',
  },
  {
    id: 'paanagam',
    name: 'Paanagam',
    tamilName: 'பானகம்',
    priceDisplay: '₹30',
    descriptionEn: 'Signature Tamil heritage jaggery cooler spiced with dry ginger and cardamom.',
  },
  {
    id: 'bun-muska',
    name: 'Bun Muska',
    tamilName: 'பன் மஸ்கா',
    priceDisplay: '₹40',
    descriptionEn: 'Soft bakery bun toasted warm and layered generously with whipped butter.',
  },
];

const DEFAULT_PUBLIC_FAQS_PREVIEW: PublicPreviewFaq[] = [
  {
    id: 'faq-location',
    questionEn: 'Where is Paanagam Café located?',
    questionTa: 'பானகம் கஃபே எங்கே உள்ளது?',
    answerEn:
      '3/15 Trichy Road, Valayapatty, Namakkal, Tamil Nadu 637020, India along the Salem–Trichy Highway corridor.',
  },
  {
    id: 'faq-hours',
    questionEn: 'What are the opening hours & grand opening date?',
    questionTa: 'கடை திறந்திருக்கும் நேரம் மற்றும் திறப்பு விழா எப்போது?',
    answerEn: 'Planned opening on 27.12.2026. Daily hours: 05:00–20:00 for early-morning coffee & evening family snacks.',
  },
];

export function AuthGate({ errorMessage }: { errorMessage?: string | null }) {
  const [signingIn, setSigningIn] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [featuredMenu, setFeaturedMenu] = useState<PublicPreviewItem[]>(DEFAULT_PUBLIC_MENU_PREVIEW);
  const [featuredFaqs, setFeaturedFaqs] = useState<PublicPreviewFaq[]>(DEFAULT_PUBLIC_FAQS_PREVIEW);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/v1/public/valayapatty-cafe', { headers: { Accept: 'application/json' } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        if (Array.isArray(data.items) && data.items.length > 0) {
          setFeaturedMenu(data.items.slice(0, 6));
        }
        if (Array.isArray(data.faqs) && data.faqs.length > 0) {
          setFeaturedFaqs(data.faqs.slice(0, 3));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSignIn = async () => {
    setSigningIn(true);
    setLocalError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: any) {
      const parsed = parseGoogleOAuthError(err);
      setLocalError(parsed.message);
    } finally {
      setSigningIn(false);
    }
  };

  const displayError = localError || errorMessage;

  return (
    <div className="min-h-screen bg-[#FFFBF2] dark:bg-[#17100C] text-[#3B261C] dark:text-[#FFF8E7]">
      {/* Owner Workspace Sign-in Section */}
      <div className="flex flex-col lg:flex-row border-b border-[#E8DEC8] dark:border-[#3E2B21]">
        <div className="flex-1 flex flex-col justify-between p-8 sm:p-12 lg:p-16 max-w-2xl">
          <div className="flex items-center gap-3">
            <img
              src="/src/assets/images/restaurant_brand_mark_1794876830447.jpg"
              alt="Paanagam Café emblem"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-lg object-cover border border-[#D6A437]/50"
            />
            <div>
              <span className="font-display text-lg font-bold tracking-tight text-[#3B261C] dark:text-[#FFF8E7] block leading-tight">
                Paanagam Intelligence
              </span>
              <span className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                Paanagam Café / பானகம் · 96degree.co.in
              </span>
            </div>
          </div>

          <div className="my-12 space-y-6">
            <p className="text-xs font-medium tracking-wide text-[#C66A32] dark:text-[#D6A437]">
              Hospitality Analytics · Bilingual AI Marketing · Local Growth · Encrypted Backups
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#3B261C] dark:text-[#FFF8E7] leading-tight">
              Unified restaurant intelligence, Tamil &amp; English AI briefings, and local growth operations.
            </h1>
            <p className="text-base text-[#6B5142] dark:text-[#D4C2AD] leading-relaxed max-w-xl">
              Monitor Facebook, Instagram, Google Business Profile, WhatsApp conversations, customer sentiment, local SEO, and AES-256-GCM encrypted Google Drive backups from your private single-owner workspace (<span className="font-mono text-[#3B261C] dark:text-[#FFF8E7]">psivakumar1974@gmail.com</span>).
            </p>

            <div className="pt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleSignIn}
                disabled={signingIn}
                className="inline-flex items-center gap-3 px-6 py-3 min-h-[44px] bg-[#3B261C] hover:bg-[#2A1A13] dark:bg-[#D6A437] dark:hover:bg-[#C6952A] disabled:opacity-60 text-[#FFF8E7] dark:text-[#17100C] text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{signingIn ? 'Signing in...' : 'Sign in as Owner (Google)'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <a
                href="/?public=valayapatty-cafe"
                className="inline-flex items-center gap-2 px-5 py-3 min-h-[44px] border border-[#D4C2AD] dark:border-[#4A3528] bg-white dark:bg-[#221712] hover:bg-[#F8F0DF] dark:hover:bg-[#2D1F18] text-[#3B261C] dark:text-[#FFF8E7] text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
              >
                <span>View Valayapatty Café &amp; FAQ</span>
                <ExternalLink className="w-4 h-4 text-[#9C5221] dark:text-[#D6A437]" />
              </a>
            </div>

            {displayError && (
              <div className="p-3 border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-200 text-sm rounded-lg">
                {displayError}
              </div>
            )}

            <div className="pt-6 border-t border-[#E8DEC8] dark:border-[#3E2B21] grid grid-cols-1 sm:grid-cols-3 gap-6 text-sm">
              <div>
                <p className="font-medium text-[#3B261C] dark:text-[#FFF8E7]">Verified Live Telemetry</p>
                <p className="text-[#6B5142] dark:text-[#D4C2AD] text-xs mt-1">
                  Zero fabricated metrics. Every chart separates live synced data from AI guidance.
                </p>
              </div>
              <div>
                <p className="font-medium text-[#3B261C] dark:text-[#FFF8E7]">Tamil &amp; English Gemini AI</p>
                <p className="text-[#6B5142] dark:text-[#D4C2AD] text-xs mt-1">
                  Server-side daily briefings, review responders, and campaign drafts grounded in real store data.
                </p>
              </div>
              <div>
                <p className="font-medium text-[#3B261C] dark:text-[#FFF8E7]">AES-256-GCM Backups</p>
                <p className="text-[#6B5142] dark:text-[#D4C2AD] text-xs mt-1">
                  Zero-knowledge encrypted backups with 11-step staged restore and automatic rollback.
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-[#6B5142] dark:text-[#D4C2AD]">
            <ShieldCheck className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437] shrink-0" />
            <span>Protected by Firebase Authentication, server-side Gemini routing, and immutable audit trails</span>
          </div>
        </div>

        <div className="hidden lg:block lg:w-1/2 relative bg-[#3B261C] overflow-hidden">
          <img
            src="/src/assets/images/paanagam_filter_coffee_hero_1795826513499.jpg"
            alt="Paanagam Café traditional brass davara South Indian filter coffee"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover opacity-85"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#22150E]/95 via-[#3B261C]/40 to-transparent flex flex-col justify-end p-12 text-[#FFF8E7]">
            <p className="text-xs font-medium text-[#D6A437]">
              Paanagam Café / பானகம் · காபியும் &gt;&lt; கதையும்
            </p>
            <p className="font-display text-2xl font-semibold mt-2 max-w-md leading-snug">
              3/15 Trichy Road, Valayapatty, Namakkal — Opening 27.12.2026 · Daily 05:00–20:00.
            </p>
          </div>
        </div>
      </div>

      {/* Public Homepage Integration — Valayapatty Local Entity, Menu & FAQ Showcase */}
      <section
        aria-labelledby="public-valayapatty-showcase"
        className="max-w-6xl mx-auto px-6 sm:px-8 py-14 space-y-10"
      >
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#9C5221] dark:text-[#D6A437]">
              Public Storefront Directory · 96degree.co.in/valayapatty-cafe
            </p>
            <h2
              id="public-valayapatty-showcase"
              className="font-display text-2xl sm:text-3xl font-bold text-[#3B261C] dark:text-[#FFF8E7]"
            >
              Paanagam Café / பானகம் — காபியும் &gt;&lt; கதையும்
            </h2>
            <p className="text-sm text-[#5A4235] dark:text-[#D4C2AD] max-w-2xl leading-relaxed">
              Conveniently located on Trichy Road (Salem–Trichy Highway corridor) in Valayapatty, Namakkal (PIN 637020), serving local families and highway travelers with early-morning traditional filter coffee and evening snacks.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <a
              href="/valayapatty-cafe"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#3B261C] hover:bg-[#2A1A13] dark:bg-[#D6A437] dark:hover:bg-[#C6952A] text-[#FFF8E7] dark:text-[#17100C] text-xs sm:text-sm font-medium transition-colors whitespace-nowrap"
            >
              Open Pre-Rendered Local Page
              <ExternalLink className="w-4 h-4" />
            </a>
            <a
              href="https://www.google.com/maps/dir/?api=1&destination=3%2F15+Trichy+Road%2C+Valayapatty%2C+Namakkal%2C+Tamil+Nadu+637020%2C+India"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#D4C2AD] dark:border-[#4A3528] text-xs sm:text-sm font-medium text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#F8F0DF] dark:hover:bg-[#221712] transition-colors whitespace-nowrap"
            >
              <Navigation className="w-4 h-4 text-[#9C5221] dark:text-[#D6A437]" />
              Google Maps Directions
            </a>
          </div>
        </div>

        <dl className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-1.5">
            <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#9C5221] dark:text-[#D6A437]">
              <MapPin className="w-4 h-4" />
              Address / முகவரி
            </dt>
            <dd>
              <address className="not-italic text-sm font-medium text-[#3B261C] dark:text-[#FFF8E7]">
                3/15 Trichy Road, Valayapatty, Namakkal, Tamil Nadu 637020, India
              </address>
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-1">
                GPS Coordinates: Pending Owner Verification
              </p>
            </dd>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-1.5">
            <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#9C5221] dark:text-[#D6A437]">
              <Clock className="w-4 h-4" />
              Opening Hours &amp; Launch
            </dt>
            <dd className="text-sm text-[#3B261C] dark:text-[#FFF8E7] space-y-1">
              <p className="font-semibold tabular-nums">05:00–20:00 Daily</p>
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                Planned Grand Opening: 27.12.2026
              </p>
            </dd>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-1.5">
            <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#9C5221] dark:text-[#D6A437]">
              <MessageCircle className="w-4 h-4" />
              Phone &amp; WhatsApp
            </dt>
            <dd className="text-sm text-[#3B261C] dark:text-[#FFF8E7] space-y-1">
              <p className="font-mono font-semibold">+91 7871797171</p>
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                Tamil &amp; English menu enquiries &amp; orders
              </p>
            </dd>
          </div>
        </dl>

        {/* Featured Verified Menu Preview */}
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold text-[#3B261C] dark:text-[#FFF8E7]">
              Verified Public Menu Highlights
            </h3>
            <a
              href="/?public=valayapatty-cafe#menu"
              className="text-xs font-medium text-[#8B4513] dark:text-[#D6A437] hover:underline underline-offset-4"
            >
              See full verified menu &amp; prices →
            </a>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {featuredMenu.map((item) => (
              <article
                key={item.id}
                className="p-4 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-1.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="font-display text-sm font-bold text-[#3B261C] dark:text-[#FFF8E7]">
                      {item.name}
                    </h4>
                    <p className="text-xs text-[#8B4513] dark:text-[#D6A437]">{item.tamilName}</p>
                  </div>
                  <span className="font-mono text-sm font-bold tabular-nums text-[#3B261C] dark:text-[#FFF8E7]">
                    {item.priceDisplay}
                  </span>
                </div>
                <p className="text-xs text-[#5A4235] dark:text-[#D4C2AD] leading-relaxed">
                  {item.descriptionEn}
                </p>
              </article>
            ))}
          </div>
        </div>

        {/* Top Bilingual FAQ Preview */}
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold text-[#3B261C] dark:text-[#FFF8E7]">
              Quick Bilingual FAQs · அடிக்கடி கேட்கப்படும் கேள்விகள்
            </h3>
            <a
              href="/?public=valayapatty-cafe#faq"
              className="text-xs font-medium text-[#8B4513] dark:text-[#D6A437] hover:underline underline-offset-4"
            >
              Read all 8 Tamil &amp; English FAQs →
            </a>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {featuredFaqs.map((faq) => (
              <article
                key={faq.id}
                className="p-4 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-1.5"
              >
                <h4 className="text-sm font-bold text-[#3B261C] dark:text-[#FFF8E7]">{faq.questionEn}</h4>
                <p className="text-xs font-medium text-[#8B4513] dark:text-[#D6A437]">{faq.questionTa}</p>
                <p className="text-xs text-[#5A4235] dark:text-[#D4C2AD] leading-relaxed pt-1">
                  {faq.answerEn}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Public Site Footer */}
      <footer className="border-t border-[#E8DEC8] dark:border-[#3E2B21] bg-[#F8F0DF] dark:bg-[#1E140F]">
        <div className="max-w-6xl mx-auto px-6 sm:px-10 py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-[#5A4235] dark:text-[#D4C2AD]">
          <p>
            © 2026 Paanagam (பானகம்) · Paanagam-Intelligence-Hub · Valayapatty, Namakkal, Tamil Nadu, India
          </p>
          <div className="flex flex-wrap items-center gap-5">
            <a
              href="/valayapatty-cafe"
              className="hover:text-[#3B261C] dark:hover:text-[#FFF8E7] underline decoration-[#D4A017] underline-offset-4"
            >
              Valayapatty Café
            </a>
            <a
              href="/privacy-policy"
              className="hover:text-[#3B261C] dark:hover:text-[#FFF8E7] underline decoration-[#D4A017] underline-offset-4"
            >
              Privacy Policy
            </a>
            <a
              href="/data-deletion"
              className="hover:text-[#3B261C] dark:hover:text-[#FFF8E7] underline decoration-[#D4A017] underline-offset-4"
            >
              Data Deletion
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
