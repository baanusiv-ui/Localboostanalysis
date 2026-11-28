export type QuoteCardTheme = 'filter_coffee' | 'emerald_heritage' | 'classic_ivory';

export interface ReviewQuoteCardOptions {
  brandName: string;
  tamilBrandName?: string;
  quoteText: string;
  authorName: string;
  rating: number;
  platformLabel: string;
  theme: QuoteCardTheme;
}

interface ThemePalette {
  bgTop: string;
  bgBottom: string;
  cardBg: string;
  cardBorder: string;
  accent: string;
  titleText: string;
  quoteText: string;
  metaText: string;
  starFill: string;
}

const THEMES: Record<QuoteCardTheme, ThemePalette> = {
  filter_coffee: {
    bgTop: '#2C1810',
    bgBottom: '#160B07',
    cardBg: '#3A2117',
    cardBorder: '#7C4D35',
    accent: '#F59E0B',
    titleText: '#FEF3C7',
    quoteText: '#FFFBEB',
    metaText: '#D6B69C',
    starFill: '#FBBF24',
  },
  emerald_heritage: {
    bgTop: '#064E3B',
    bgBottom: '#022C22',
    cardBg: '#065F46',
    cardBorder: '#10B981',
    accent: '#A7F3D0',
    titleText: '#ECFDF5',
    quoteText: '#FFFFFF',
    metaText: '#A7F3D0',
    starFill: '#FCD34D',
  },
  classic_ivory: {
    bgTop: '#F8FAFC',
    bgBottom: '#E2E8F0',
    cardBg: '#FFFFFF',
    cardBorder: '#CBD5E1',
    accent: '#0F172A',
    titleText: '#0F172A',
    quoteText: '#1E293B',
    metaText: '#64748B',
    starFill: '#D97706',
  },
};

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return ['"Loved the authentic hospitality and fresh filter coffee!"'];

  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.length > 0) {
    const last = lines[maxLines - 1];
    if (ctx.measureText(`${last}...`).width <= maxWidth && !cleaned.endsWith(last)) {
      lines[maxLines - 1] = `${last.replace(/[.,!?]+$/, '')}...`;
    }
  }
  return lines;
}

export function renderReviewQuoteCardToCanvas(
  canvas: HTMLCanvasElement,
  opts: ReviewQuoteCardOptions
): void {
  const size = 1080;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const palette = THEMES[opts.theme] || THEMES.filter_coffee;

  // Background gradient
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, palette.bgTop);
  grad.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Inner card frame
  const pad = 84;
  const inner = size - pad * 2;
  ctx.fillStyle = palette.cardBg;
  ctx.strokeStyle = palette.cardBorder;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(pad, pad, inner, inner, 32);
  ctx.fill();
  ctx.stroke();

  // Brand top label
  ctx.textAlign = 'center';
  ctx.fillStyle = palette.accent;
  ctx.font = '600 28px "Plus Jakarta Sans", system-ui, sans-serif';
  const brandLine = opts.tamilBrandName
    ? `${opts.brandName.toUpperCase()}  ·  ${opts.tamilBrandName}`
    : opts.brandName.toUpperCase();
  ctx.fillText(brandLine, size / 2, 178);

  // Star rating row
  const stars = Math.max(1, Math.min(5, Math.round(opts.rating || 5)));
  ctx.fillStyle = palette.starFill;
  ctx.font = '600 44px system-ui, sans-serif';
  ctx.fillText('★'.repeat(stars) + '☆'.repeat(5 - stars), size / 2, 265);

  // Opening quotation glyph
  ctx.fillStyle = palette.accent;
  ctx.font = '700 96px Georgia, serif';
  ctx.fillText('“', size / 2, 375);

  // Wrapped review quote
  ctx.fillStyle = palette.quoteText;
  ctx.font = '500 42px "Plus Jakarta Sans", "Noto Sans Tamil", system-ui, sans-serif';
  const lines = wrapCanvasText(ctx, opts.quoteText, inner - 140, 7);
  const lineHeight = 62;
  const totalTextHeight = lines.length * lineHeight;
  const startY = Math.max(430, 560 - totalTextHeight / 2);

  lines.forEach((line, idx) => {
    ctx.fillText(line, size / 2, startY + idx * lineHeight);
  });

  // Divider line
  ctx.strokeStyle = palette.cardBorder;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(size / 2 - 120, 825);
  ctx.lineTo(size / 2 + 120, 825);
  ctx.stroke();

  // Author & Source
  ctx.fillStyle = palette.titleText;
  ctx.font = '600 32px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`— ${opts.authorName || 'Happy Guest'}`, size / 2, 882);

  ctx.fillStyle = palette.metaText;
  ctx.font = '500 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`Verified Review · ${opts.platformLabel || 'Google Business'}`, size / 2, 926);
}
