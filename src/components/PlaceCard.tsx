import { useState } from 'react';
import {
  Clock,
  Compass,
  ExternalLink,
  MapPin,
  MessageSquare,
  Pencil,
  Phone,
  Sparkles,
  Star,
  Target,
  X,
} from 'lucide-react';

export interface PlaceCardData {
  restaurantId: number;
  name: string;
  logoUrl: string;
  address: string;
  city: string;
  category: string;
  phone: string;
  openingHours: string;
  googleMapsUrl: string;
  facebookUrl: string;
  instagramUrl: string;
  whatsappConnected: boolean;
  googleConnected: boolean;
  googleRating: number | null;
  googleReviewCount: number | null;
  latestReview: {
    author: string;
    rating: number;
    source: string;
    text: string;
    createdAt: string;
  } | null;
  completenessScore: number;
  visibilityMetrics: {
    profileViews: number | null;
    directionRequests: number | null;
    callClicks: number | null;
    statusLabel: string;
  };
}

interface PlaceCardProps {
  data: PlaceCardData;
  onViewReviews: () => void;
  onAnalyseCompetitors: () => void;
  onGenerateGrowthRecommendations: () => void;
  onEditProfile: () => void;
}

export function PlaceCard({
  data,
  onViewReviews,
  onAnalyseCompetitors,
  onGenerateGrowthRecommendations,
  onEditProfile,
}: PlaceCardProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);

  const mapsUrl =
    data.googleMapsUrl ||
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      `${data.name} ${data.address}`
    )}`;

  return (
    <>
      <section className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
            <img
              src={data.logoUrl}
              alt={`${data.name} logo`}
              referrerPolicy="no-referrer"
              className="w-14 h-14 rounded-xl object-cover border border-[#D6A437]/50 shrink-0"
            />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h2 className="font-display text-lg font-semibold text-[#3B261C] dark:text-[#FFF8E7] truncate">
                  {data.name}
                </h2>
                <span className="text-xs font-medium text-[#C66A32] dark:text-[#D6A437]">
                  {data.category}
                </span>
              </div>
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#C66A32] dark:text-[#D6A437] shrink-0" />
                <span className="truncate">{data.address}</span>
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>{data.openingHours}</span>
                </span>
                {data.phone && (
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Phone className="w-3.5 h-3.5 shrink-0" />
                    <span>{data.phone}</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-5 shrink-0 border-t sm:border-t-0 pt-3 sm:pt-0 border-[#E8DEC8] dark:border-[#3E2B21]">
            <div className="text-left sm:text-right">
              <div className="flex items-center sm:justify-end gap-1 text-[#3B261C] dark:text-[#FFF8E7]">
                <Star className="w-4 h-4 fill-[#D6A437] text-[#D6A437]" />
                <span className="font-display text-xl font-bold tabular-nums">
                  {data.googleRating !== null ? data.googleRating.toFixed(1) : '—'}
                </span>
              </div>
              <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD] tabular-nums">
                {data.googleReviewCount !== null
                  ? `${data.googleReviewCount} verified review(s)`
                  : 'Awaiting Sync'}
              </p>
            </div>
            <div className="h-9 w-px bg-[#E8DEC8] dark:bg-[#3E2B21]" />
            <div className="text-left sm:text-right">
              <p className="font-display text-xl font-bold text-[#3B261C] dark:text-[#FFF8E7] tabular-nums">
                {data.completenessScore}%
              </p>
              <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">Profile Score</p>
            </div>
          </div>
        </div>

        {/* Visibility Metrics & Channel Links */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-4 border-t border-[#E8DEC8] dark:border-[#3E2B21]">
          <div className="rounded-lg bg-[#FFF8E7]/70 dark:bg-[#2C1E17] p-3">
            <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">Maps Views · Directions · Calls</p>
            <p className="mt-1 text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7] tabular-nums">
              {data.visibilityMetrics.profileViews !== null
                ? `${data.visibilityMetrics.profileViews} · ${data.visibilityMetrics.directionRequests ?? 0} · ${data.visibilityMetrics.callClicks ?? 0}`
                : data.visibilityMetrics.statusLabel}
            </p>
          </div>

          <div className="rounded-lg bg-[#FFF8E7]/70 dark:bg-[#2C1E17] p-3">
            <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">Connected Presence</p>
            <p className="mt-1 text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7]">
              Google {data.googleConnected ? 'Connected' : 'Disconnected'} · WhatsApp{' '}
              {data.whatsappConnected ? 'Connected' : 'Disconnected'}
            </p>
            <div className="mt-1 flex items-center gap-3 text-[11px]">
              {data.facebookUrl ? (
                <a
                  href={data.facebookUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#C66A32] dark:text-[#D6A437] hover:underline"
                >
                  Facebook
                </a>
              ) : (
                <span className="text-[#8E7463]">Facebook Not Linked</span>
              )}
              <span>·</span>
              {data.instagramUrl ? (
                <a
                  href={data.instagramUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#C66A32] dark:text-[#D6A437] hover:underline"
                >
                  Instagram
                </a>
              ) : (
                <span className="text-[#8E7463]">Instagram Not Linked</span>
              )}
            </div>
          </div>

          <div className="rounded-lg bg-[#FFF8E7]/70 dark:bg-[#2C1E17] p-3">
            <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">Latest Verified Review</p>
            {data.latestReview ? (
              <p className="mt-1 text-xs text-[#3B261C] dark:text-[#FFF8E7] line-clamp-2">
                <span className="font-semibold">{data.latestReview.rating}★</span>{' '}
                {data.latestReview.author}: &ldquo;{data.latestReview.text}&rdquo;
              </p>
            ) : (
              <p className="mt-1 text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                No synced reviews yet
              </p>
            )}
          </div>
        </div>

        {/* 6 Interactive PlaceCard Actions */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#E8DEC8] dark:border-[#3E2B21]">
          <button
            type="button"
            onClick={() => setDetailsOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg bg-[#3B261C] text-[#FFF8E7] hover:bg-[#2A1A13] dark:bg-[#D6A437] dark:text-[#17100C] text-xs font-medium transition-colors cursor-pointer"
          >
            <Compass className="w-3.5 h-3.5" />
            <span>View Details</span>
          </button>

          <a
            href={mapsUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] text-xs font-medium transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#C66A32] dark:text-[#D6A437]" />
            <span>Open Google Maps</span>
          </a>

          <button
            type="button"
            onClick={onViewReviews}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] text-xs font-medium transition-colors cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5 text-[#C66A32] dark:text-[#D6A437]" />
            <span>View Reviews</span>
          </button>

          <button
            type="button"
            onClick={onAnalyseCompetitors}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] text-xs font-medium transition-colors cursor-pointer"
          >
            <Target className="w-3.5 h-3.5 text-[#C66A32] dark:text-[#D6A437]" />
            <span>Analyse Competitors</span>
          </button>

          <button
            type="button"
            onClick={onGenerateGrowthRecommendations}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] text-xs font-medium transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#C66A32] dark:text-[#D6A437]" />
            <span>Growth Recommendations</span>
          </button>

          <button
            type="button"
            onClick={onEditProfile}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] text-xs font-medium transition-colors cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5 text-[#C66A32] dark:text-[#D6A437]" />
            <span>Edit Authorized Profile</span>
          </button>
        </div>
      </section>

      {detailsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label="Business Place Card Details"
          onClick={() => setDetailsOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src={data.logoUrl}
                  alt={data.name}
                  referrerPolicy="no-referrer"
                  className="w-11 h-11 rounded-lg object-cover border border-[#D6A437]/50"
                />
                <div>
                  <h3 className="font-display text-base font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                    {data.name}
                  </h3>
                  <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">{data.category}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailsOpen(false)}
                className="p-2 rounded-lg text-[#6B5142] hover:bg-[#FFF8E7] dark:text-[#D4C2AD] dark:hover:bg-[#2C1E17] cursor-pointer"
                aria-label="Close details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border-t border-[#E8DEC8] dark:border-[#3E2B21] pt-4">
              <div>
                <dt className="text-[#6B5142] dark:text-[#D4C2AD]">Address</dt>
                <dd className="mt-0.5 font-medium text-[#3B261C] dark:text-[#FFF8E7]">{data.address}</dd>
              </div>
              <div>
                <dt className="text-[#6B5142] dark:text-[#D4C2AD]">Phone</dt>
                <dd className="mt-0.5 font-medium text-[#3B261C] dark:text-[#FFF8E7] tabular-nums">
                  {data.phone || 'Not set'}
                </dd>
              </div>
              <div>
                <dt className="text-[#6B5142] dark:text-[#D4C2AD]">Opening Hours</dt>
                <dd className="mt-0.5 font-medium text-[#3B261C] dark:text-[#FFF8E7]">
                  {data.openingHours}
                </dd>
              </div>
              <div>
                <dt className="text-[#6B5142] dark:text-[#D4C2AD]">Profile Completeness</dt>
                <dd className="mt-0.5 font-medium text-[#3B261C] dark:text-[#FFF8E7] tabular-nums">
                  {data.completenessScore}%
                </dd>
              </div>
            </dl>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#E8DEC8] dark:border-[#3E2B21]">
              <button
                type="button"
                onClick={() => {
                  setDetailsOpen(false);
                  onEditProfile();
                }}
                className="px-4 py-2 min-h-[40px] rounded-lg bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] text-xs font-medium cursor-pointer"
              >
                Edit Business Profile
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
