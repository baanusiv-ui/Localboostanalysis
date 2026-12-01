import dns from 'node:dns/promises';
import net from 'node:net';
import { GoogleGenAI, Type } from '@google/genai';
import { executeAIRouterJson, shouldUseAIRouterForText } from './airouter-provider.ts';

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

export interface WebsiteScanSignals {
  finalUrl: string;
  title: string;
  description: string;
  extractedHexColors: string[];
  extractedFonts: string[];
  textExcerpt: string;
}

const HEX_COLOR_RE = /#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;
const SAFE_HEX_RE = /^#[0-9a-fA-F]{6}$/;
const MAX_HTML_BYTES = 200_000;
const POMELLI_TEXT_MODEL = 'gemini-4-hydrogen';

function createGeminiClient(): GoogleGenAI {
  if (shouldUseAIRouterForText()) {
    return {
      models: {
        generateContent: async (reqParams: any) => {
          const schemaKeys = Object.keys(reqParams?.config?.responseSchema?.properties || {});
          const schemaHint =
            schemaKeys.length > 0
              ? `\nReturn strictly valid JSON with keys: ${schemaKeys.join(', ')}.`
              : '\nReturn strictly valid JSON only.';
          const res = await executeAIRouterJson<any>({
            systemPrompt: `${String(reqParams?.config?.systemInstruction || 'You are a senior hospitality brand director.')}${schemaHint}`,
            userPrompt:
              typeof reqParams?.contents === 'string'
                ? reqParams.contents
                : JSON.stringify(reqParams?.contents),
            temperature: 0.35,
            maxTokens: 2048,
          });
          return { text: res.rawText || JSON.stringify(res.parsed) };
        },
      },
    } as unknown as GoogleGenAI;
  }

  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error(
      'AIROUTER_API_KEY / GEMINI_API_KEY is not configured on the server. Configure AIROUTER_API_KEY in Settings.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isTransientGeminiError(err: any): boolean {
  const status = Number(err?.status || err?.statusCode || 0);
  if (status === 400 || status === 401 || status === 402 || status === 403 || status === 404 || status === 429) {
    return false;
  }
  const msg = String(err?.message || '').toLowerCase();
  if (
    msg.includes('"code":402') ||
    msg.includes('prepayment credits') ||
    msg.includes('resource_exhausted') ||
    msg.includes('permission_denied') ||
    msg.includes('api_key_invalid')
  ) {
    return false;
  }
  return status >= 500 || msg.includes('unavailable') || msg.includes('timeout') || msg.includes('econnreset');
}

async function generateContentWithTransientRetry(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['models']['generateContent']>[0]
) {
  let attempt = 0;
  while (true) {
    try {
      return await ai.models.generateContent(params);
    } catch (err) {
      attempt += 1;
      if (attempt >= 2 || !isTransientGeminiError(err)) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 800 * attempt));
    }
  }
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

export function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = String(ipRaw || '').trim().toLowerCase();
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    return isPrivateOrReservedIpv4(ip);
  }
  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80:')) return true;
    if (ip.startsWith('::ffff:')) {
      const mapped = ip.slice('::ffff:'.length);
      if (net.isIPv4(mapped)) return isPrivateOrReservedIpv4(mapped);
    }
    return false;
  }
  return true;
}

export async function validatePublicWebsiteUrl(
  rawUrl: string,
  lookupFn: (host: string) => Promise<Array<{ address: string }>> = (host) =>
    dns.lookup(host, { all: true })
): Promise<URL> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    throw new Error('Website URL is empty.');
  }
  const normalized = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error('Please enter a valid website URL (e.g. https://paanagam.in).');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// website URLs are supported.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Website URLs containing embedded credentials are not allowed.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Private, loopback, or local hostnames cannot be scanned.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Private or reserved IP addresses cannot be scanned.');
    }
    return parsed;
  }

  const resolved = await lookupFn(host).catch(() => []);
  if (!resolved.length) {
    throw new Error(`Unable to resolve hostname "${host}".`);
  }
  for (const rec of resolved) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('Target website resolves to a private or reserved network address.');
    }
  }

  return parsed;
}

function expandHex3(hex: string): string {
  const clean = hex.toLowerCase();
  if (clean.length === 4) {
    return `#${clean[1]}${clean[1]}${clean[2]}${clean[2]}${clean[3]}${clean[3]}`;
  }
  return clean;
}

export function normalizeHexColor(raw: unknown, fallback: string): string {
  const candidate = expandHex3(String(raw || '').trim());
  return SAFE_HEX_RE.test(candidate) ? candidate.toUpperCase() : fallback;
}

export async function scanPublicWebsiteForBrandSignals(
  rawUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<WebsiteScanSignals> {
  const validatedUrl = await validatePublicWebsiteUrl(rawUrl);

  const res = await fetchImpl(validatedUrl.toString(), {
    method: 'GET',
    redirect: 'manual',
    signal: AbortSignal.timeout(7000),
    headers: {
      'User-Agent': 'PaanagamIntelligence-BrandDNA-Scanner/1.0',
      Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
    },
  });

  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get('location');
    if (loc) {
      const nextUrl = new URL(loc, validatedUrl);
      await validatePublicWebsiteUrl(nextUrl.toString());
    }
    throw new Error(
      `Website returned HTTP ${res.status} redirect. Please enter the final canonical https:// URL directly.`
    );
  }

  if (!res.ok) {
    throw new Error(`Website returned HTTP ${res.status} while scanning for Business DNA.`);
  }

  const rawText = (await res.text()).slice(0, MAX_HTML_BYTES);

  const titleMatch = rawText.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = String(titleMatch?.[1] || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);

  const metaDescMatch =
    rawText.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
    rawText.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i);
  const description = String(metaDescMatch?.[1] || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);

  const colorCounts = new Map<string, number>();
  for (const match of rawText.matchAll(HEX_COLOR_RE)) {
    const hex = expandHex3(match[0]).toUpperCase();
    if (hex === '#FFFFFF' || hex === '#000000') continue;
    colorCounts.set(hex, (colorCounts.get(hex) || 0) + 1);
  }
  const extractedHexColors = Array.from(colorCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([hex]) => hex);

  const fontMatches = Array.from(rawText.matchAll(/font-family\s*:\s*([^;}{]+)/gi))
    .map((m) => String(m[1] || '').split(',')[0].replace(/['"]/g, '').trim())
    .filter((f) => f.length >= 2 && f.length <= 40 && !/^(inherit|initial|sans-serif|serif|monospace)$/i.test(f));
  const extractedFonts = Array.from(new Set(fontMatches)).slice(0, 5);

  const textExcerpt = rawText
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2800);

  return {
    finalUrl: validatedUrl.toString(),
    title,
    description,
    extractedHexColors,
    extractedFonts,
    textExcerpt,
  };
}

export function sanitizeBusinessDnaProfile(
  raw: Partial<BusinessDnaProfile>,
  fallbackBrandName: string
): BusinessDnaProfile {
  const palette = raw.colorPalette || ({} as Partial<BusinessDnaProfile['colorPalette']>);
  const typography = raw.typography || ({} as Partial<BusinessDnaProfile['typography']>);

  const toStringList = (arr: unknown, maxItems: number, maxLen: number): string[] =>
    Array.isArray(arr)
      ? arr
          .map((item) => String(item || '').trim().slice(0, maxLen))
          .filter(Boolean)
          .slice(0, maxItems)
      : [];

  return {
    brandName: String(raw.brandName || fallbackBrandName || 'Restaurant').trim().slice(0, 120),
    websiteUrl: String(raw.websiteUrl || '').trim().slice(0, 240),
    tagline: String(raw.tagline || '').trim().slice(0, 180),
    brandSummary: String(raw.brandSummary || '').trim().slice(0, 600),
    toneOfVoice: toStringList(raw.toneOfVoice, 6, 48),
    tamilVoiceGuidance: String(raw.tamilVoiceGuidance || '').trim().slice(0, 320),
    valuePropositions: toStringList(raw.valuePropositions, 5, 160),
    targetAudience: toStringList(raw.targetAudience, 5, 120),
    colorPalette: {
      primary: normalizeHexColor(palette.primary, '#0F5132'),
      secondary: normalizeHexColor(palette.secondary, '#92400E'),
      accent: normalizeHexColor(palette.accent, '#D97706'),
      surface: normalizeHexColor(palette.surface, '#FAF8F5'),
      text: normalizeHexColor(palette.text, '#0F172A'),
    },
    typography: {
      displayFont: String(typography.displayFont || 'Fraunces').trim().slice(0, 60),
      bodyFont: String(typography.bodyFont || 'Plus Jakarta Sans').trim().slice(0, 60),
      styleNotes: String(typography.styleNotes || '').trim().slice(0, 220),
    },
    photographyStyle: String(raw.photographyStyle || '').trim().slice(0, 420),
    heroDishes: toStringList(raw.heroDishes, 8, 80),
    sourceNote: String(raw.sourceNote || 'Synthesized from Restaurant Profile & Menu').trim().slice(0, 200),
    updatedAt: new Date().toISOString(),
  };
}

export async function extractBusinessDnaWithGemini(params: {
  restaurantName: string;
  cuisineType?: string;
  city?: string;
  brandDescription?: string;
  menuItems: Array<{ name: string; category?: string; price?: string; description?: string }>;
  websiteUrl?: string;
  additionalNotes?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ dna: BusinessDnaProfile; websiteScanned: boolean; scanWarning: string | null }> {
  let websiteSignals: WebsiteScanSignals | null = null;
  let scanWarning: string | null = null;

  if (params.websiteUrl && params.websiteUrl.trim()) {
    try {
      websiteSignals = await scanPublicWebsiteForBrandSignals(
        params.websiteUrl.trim(),
        params.fetchImpl
      );
    } catch (err: any) {
      scanWarning = String(err?.message || 'Could not scan website URL; built DNA from restaurant profile.');
    }
  }

  const ai = createGeminiClient();

  const menuContext = params.menuItems
    .slice(0, 20)
    .map((m) => `- ${m.name}${m.category ? ` (${m.category})` : ''}${m.price ? ` · ${m.price}` : ''}`)
    .join('\n');

  const prompt = [
    'Build a Google Pomelli-style "Business DNA" brand profile for this restaurant so all future social campaigns and AI food photography stay strictly on-brand.',
    '',
    `Restaurant Name: ${params.restaurantName}`,
    params.cuisineType ? `Cuisine: ${params.cuisineType}` : '',
    params.city ? `Location: ${params.city}` : '',
    params.brandDescription ? `Brand Description: ${params.brandDescription}` : '',
    params.additionalNotes ? `Owner Creative Notes: ${params.additionalNotes}` : '',
    menuContext ? `Menu Highlights:\n${menuContext}` : '',
    websiteSignals
      ? [
          '',
          'Scanned Website Signals:',
          `URL: ${websiteSignals.finalUrl}`,
          websiteSignals.title ? `Title: ${websiteSignals.title}` : '',
          websiteSignals.description ? `Meta Description: ${websiteSignals.description}` : '',
          websiteSignals.extractedHexColors.length > 0
            ? `Detected Website Hex Colors: ${websiteSignals.extractedHexColors.join(', ')}`
            : '',
          websiteSignals.extractedFonts.length > 0
            ? `Detected Website Fonts: ${websiteSignals.extractedFonts.join(', ')}`
            : '',
          websiteSignals.textExcerpt ? `Page Copy Excerpt: ${websiteSignals.textExcerpt}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      : '',
    '',
    'Requirements:',
    '- Return cohesive 6-digit hex colors (#RRGGBB) suitable for hospitality visual design.',
    '- Include practical Tamil/Tanglish voice guidance alongside English brand tone.',
    '- Write concrete, camera-ready food photography direction (lighting, surface, props, mood).',
    '- Never fabricate fake awards or certifications.',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await generateContentWithTransientRetry(ai, {
    model: POMELLI_TEXT_MODEL,
    contents: prompt,
    config: {
      systemInstruction:
        'You are a senior hospitality brand director building structured Business DNA profiles for on-brand social marketing.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          brandName: { type: Type.STRING },
          tagline: { type: Type.STRING },
          brandSummary: { type: Type.STRING },
          toneOfVoice: { type: Type.ARRAY, items: { type: Type.STRING } },
          tamilVoiceGuidance: { type: Type.STRING },
          valuePropositions: { type: Type.ARRAY, items: { type: Type.STRING } },
          targetAudience: { type: Type.ARRAY, items: { type: Type.STRING } },
          colorPalette: {
            type: Type.OBJECT,
            properties: {
              primary: { type: Type.STRING },
              secondary: { type: Type.STRING },
              accent: { type: Type.STRING },
              surface: { type: Type.STRING },
              text: { type: Type.STRING },
            },
          },
          typography: {
            type: Type.OBJECT,
            properties: {
              displayFont: { type: Type.STRING },
              bodyFont: { type: Type.STRING },
              styleNotes: { type: Type.STRING },
            },
          },
          photographyStyle: { type: Type.STRING },
          heroDishes: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
      },
    },
  });

  const parsed = JSON.parse(String(response.text || '{}').trim());
  const dna = sanitizeBusinessDnaProfile(
    {
      ...parsed,
      brandName: parsed.brandName || params.restaurantName,
      websiteUrl: websiteSignals?.finalUrl || params.websiteUrl || '',
      sourceNote: websiteSignals
        ? `Extracted from ${websiteSignals.finalUrl} + Restaurant Profile`
        : 'Synthesized from Restaurant Profile & Menu Catalog',
    },
    params.restaurantName
  );

  return {
    dna,
    websiteScanned: Boolean(websiteSignals),
    scanWarning,
  };
}

export async function generateOnBrandCampaignsWithGemini(params: {
  dna: BusinessDnaProfile;
  objective: string;
  platform: string;
  aspectRatio: '1:1' | '3:4' | '4:3' | '9:16' | '16:9';
  focusDish?: string;
  customBrief?: string;
}): Promise<PomelliCampaignConcept[]> {
  const ai = createGeminiClient();

  const prompt = [
    'Using the Business DNA below, generate 3 distinct, immediately usable on-brand social media campaign assets in the style of Google Pomelli.',
    '',
    `Business DNA JSON:\n${JSON.stringify(params.dna)}`,
    '',
    `Campaign Objective: ${params.objective}`,
    `Target Platform: ${params.platform}`,
    `Preferred Aspect Ratio: ${params.aspectRatio}`,
    params.focusDish ? `Spotlight Dish / Offer: ${params.focusDish}` : '',
    params.customBrief ? `Additional Owner Brief: ${params.customBrief}` : '',
    '',
    'For each of the 3 concepts return:',
    '- title: crisp campaign concept name',
    '- headline: punchy 3–6 word visual overlay headline',
    '- subheadline: concise supporting line (max 12 words)',
    '- ctaText: crisp 2–4 word call to action',
    '- captionEnglish: ready-to-post English caption matching brand tone',
    '- captionTamil: natural Tamil/Tanglish caption matching tamilVoiceGuidance',
    '- hashtags: 5–8 relevant hashtags',
    '- visualStyleNotes: layout & color application guidance referencing the exact Business DNA hex colors',
    '- imagePrompt: detailed photographic art-direction prompt anchored to the Business DNA photographyStyle, lighting, colors, and spotlight dish (no garish stock-photo clichés, no watermarked text)',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await generateContentWithTransientRetry(ai, {
    model: POMELLI_TEXT_MODEL,
    contents: prompt,
    config: {
      systemInstruction:
        'You are an executive creative director generating strictly on-brand restaurant marketing campaigns anchored to a verified Business DNA profile.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          concepts: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                headline: { type: Type.STRING },
                subheadline: { type: Type.STRING },
                ctaText: { type: Type.STRING },
                captionEnglish: { type: Type.STRING },
                captionTamil: { type: Type.STRING },
                hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
                visualStyleNotes: { type: Type.STRING },
                imagePrompt: { type: Type.STRING },
              },
            },
          },
        },
      },
    },
  });

  const parsed = JSON.parse(String(response.text || '{}').trim());
  const rawConcepts = Array.isArray(parsed?.concepts) ? parsed.concepts : [];

  return rawConcepts.slice(0, 3).map((item: any, idx: number) => ({
    id: `pomelli_${Date.now()}_${idx + 1}`,
    title: String(item?.title || `Campaign Concept ${idx + 1}`).trim().slice(0, 120),
    objective: params.objective,
    platform: params.platform,
    aspectRatio: params.aspectRatio,
    headline: String(item?.headline || '').trim().slice(0, 90),
    subheadline: String(item?.subheadline || '').trim().slice(0, 140),
    ctaText: String(item?.ctaText || 'Visit Us Today').trim().slice(0, 48),
    captionEnglish: String(item?.captionEnglish || '').trim().slice(0, 1200),
    captionTamil: String(item?.captionTamil || '').trim().slice(0, 1200),
    hashtags: Array.isArray(item?.hashtags)
      ? item.hashtags
          .map((h: any) => String(h || '').trim())
          .filter(Boolean)
          .slice(0, 10)
      : [],
    visualStyleNotes: String(item?.visualStyleNotes || '').trim().slice(0, 400),
    imagePrompt: String(item?.imagePrompt || '').trim().slice(0, 1200),
  }));
}

export function buildPomelliExternalBrief(dna: BusinessDnaProfile): string {
  return [
    `Brand: ${dna.brandName}`,
    dna.websiteUrl ? `Website: ${dna.websiteUrl}` : '',
    dna.tagline ? `Tagline: ${dna.tagline}` : '',
    `Summary: ${dna.brandSummary}`,
    `Tone of Voice: ${dna.toneOfVoice.join(', ')}`,
    dna.tamilVoiceGuidance ? `Tamil / Regional Voice: ${dna.tamilVoiceGuidance}` : '',
    `Brand Palette: Primary ${dna.colorPalette.primary}, Secondary ${dna.colorPalette.secondary}, Accent ${dna.colorPalette.accent}, Surface ${dna.colorPalette.surface}`,
    `Typography: ${dna.typography.displayFont} + ${dna.typography.bodyFont}`,
    `Photography Direction: ${dna.photographyStyle}`,
    dna.heroDishes.length > 0 ? `Hero Menu Items: ${dna.heroDishes.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
