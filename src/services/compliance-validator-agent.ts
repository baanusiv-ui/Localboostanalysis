export type CompliancePlatform = 'facebook' | 'instagram' | 'google_business';
export type ComplianceSeverity = 'blocker' | 'warning';
export type ComplianceOverallStatus = 'passed' | 'warnings' | 'blocked';

export interface ComplianceIssue {
  id: string;
  code: string;
  platform: CompliancePlatform;
  platformLabel: string;
  severity: ComplianceSeverity;
  field: 'caption' | 'hashtags' | 'media' | 'cta' | 'url' | 'policy';
  title: string;
  message: string;
  recommendation: string;
  apiConstraint: string;
}

export interface PlatformComplianceMetrics {
  characterCount: number;
  characterLimit: number;
  hashtagCount: number;
  hashtagLimit: number | null;
  mentionCount: number;
  hasMedia: boolean;
  mediaFormat: string | null;
  aspectRatio: string | null;
}

export interface PlatformComplianceResult {
  platform: CompliancePlatform;
  platformLabel: string;
  status: ComplianceOverallStatus;
  blockersCount: number;
  warningsCount: number;
  passedChecksCount: number;
  metrics: PlatformComplianceMetrics;
  issues: ComplianceIssue[];
}

export interface ComplianceValidationReport {
  agentName: 'ComplianceValidatorAgent';
  checkedAt: string;
  status: ComplianceOverallStatus;
  canEnterApprovalCentre: boolean;
  evaluatedPlatforms: CompliancePlatform[];
  blockersCount: number;
  warningsCount: number;
  passedChecksCount: number;
  summary: string;
  platformResults: PlatformComplianceResult[];
  issues: ComplianceIssue[];
}

export interface ComplianceValidationInput {
  title?: string | null;
  platform?: string | null;
  platforms?: CompliancePlatform[];
  postType?: string | null;
  caption?: string | null;
  hashtags?: string[] | null;
  cta?: string | null;
  ctaUrl?: string | null;
  hasMedia?: boolean;
  mediaType?: 'image' | 'video' | null;
  mediaFormat?: string | null;
  mediaUrl?: string | null;
  aspectRatio?: string | null;
}

const PLATFORM_LABELS: Record<CompliancePlatform, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  google_business: 'Google Business Profile',
};

const INSTAGRAM_CHAR_LIMIT = 2200;
const INSTAGRAM_FOLD_WARNING_CHARS = 1800;
const INSTAGRAM_MAX_HASHTAGS = 30;
const INSTAGRAM_RECOMMENDED_HASHTAGS = 5;
const INSTAGRAM_MAX_MENTIONS = 20;

const FACEBOOK_CHAR_LIMIT = 63206;
const FACEBOOK_TRUNCATION_WARNING_CHARS = 480;
const FACEBOOK_RECOMMENDED_HASHTAGS = 10;

const GBP_CHAR_LIMIT = 1500;
const GBP_PREVIEW_WARNING_CHARS = 300;
const GBP_RECOMMENDED_HASHTAGS = 5;

const URL_REGEX = /\b(?:https?:\/\/|www\.)[^\s<>()]+/gi;
const UNSAFE_SCHEME_REGEX = /\b(?:javascript|data|vbscript|file):/i;
const PHONE_NUMBER_REGEX =
  /(?:(?:\+|00)\d{1,3}[\s.-]?(?:\(?\d{2,5}\)?[\s.-]?){1,3}\d{3,5}\b|\b\(?\d{3,4}\)?[\s.-]\d{3,4}[\s.-]\d{3,4}\b|\b\d{5}[\s.-]\d{5}\b|\b[6-9]\d{9}\b)/;
const ENGAGEMENT_BAIT_REGEX =
  /\b(tag\s+\d+\s+friends?|like\s+and\s+share\s+to\s+win|comment\s+["']?[a-z]+["']?\s+to\s+win|share\s+this\s+to\s+enter)\b/i;
const PROHIBITED_CLAIMS_REGEX =
  /\b(guaranteed\s+cure|cures?\s+(?:diabetes|cancer|covid)|100%\s+free\s+no\s+catch|miracle\s+weight\s+loss)\b/i;

export function resolveCompliancePlatforms(
  platform?: string | null,
  explicitPlatforms?: CompliancePlatform[]
): CompliancePlatform[] {
  if (Array.isArray(explicitPlatforms) && explicitPlatforms.length > 0) {
    const unique = new Set<CompliancePlatform>();
    for (const p of explicitPlatforms) {
      if (p === 'facebook' || p === 'instagram' || p === 'google_business') {
        unique.add(p);
      }
    }
    if (unique.size > 0) return Array.from(unique);
  }

  const raw = String(platform || '').toLowerCase();
  const matched: CompliancePlatform[] = [];

  if (/facebook|\bfb\b/.test(raw)) matched.push('facebook');
  if (/instagram|\big\b|reel/.test(raw)) matched.push('instagram');
  if (/google|\bgbp\b|\bgmb\b|maps/.test(raw)) matched.push('google_business');

  if (matched.length > 0) return matched;
  // Multi-channel or unspecified drafts are checked against all three external APIs
  return ['facebook', 'instagram', 'google_business'];
}

function extractHashtags(caption: string, explicitHashtags?: string[] | null): string[] {
  const seen = new Set<string>();
  const inlineMatches = caption.match(/#[\p{L}\p{N}_]+/gu) || [];
  for (const tag of inlineMatches) {
    seen.add(tag.toLowerCase());
  }
  if (Array.isArray(explicitHashtags)) {
    for (const raw of explicitHashtags) {
      const cleaned = String(raw || '').trim();
      if (!cleaned) continue;
      const normalized = cleaned.startsWith('#') ? cleaned : `#${cleaned}`;
      seen.add(normalized.toLowerCase());
    }
  }
  return Array.from(seen);
}

function extractMentions(caption: string): string[] {
  const matches = caption.match(/(?:^|\s)@[a-zA-Z0-9._]+/g) || [];
  return matches.map((m) => m.trim().toLowerCase());
}

function inferMediaFormat(format?: string | null, mediaUrl?: string | null): string | null {
  if (format && format.trim()) {
    return format.trim().toLowerCase().replace(/^\./, '');
  }
  const url = String(mediaUrl || '').trim();
  if (!url) return null;
  const dataUriMatch = url.match(/^data:(?:image|video)\/([a-z0-9.+-]+);/i);
  if (dataUriMatch) {
    const subtype = dataUriMatch[1].toLowerCase();
    return subtype === 'jpeg' ? 'jpg' : subtype;
  }
  const extMatch = url.split('?')[0].match(/\.([a-z0-9]{2,5})$/i);
  if (extMatch) {
    const ext = extMatch[1].toLowerCase();
    return ext === 'jpeg' ? 'jpg' : ext;
  }
  return null;
}

function parseAspectRatio(ratio?: string | null): number | null {
  const raw = String(ratio || '').trim();
  if (!raw) return null;
  const colonMatch = raw.match(/^(\d+(?:\.\d+)?)\s*[:/x]\s*(\d+(?:\.\d+)?)$/i);
  if (colonMatch) {
    const w = Number(colonMatch[1]);
    const h = Number(colonMatch[2]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      return w / h;
    }
  }
  const numeric = Number(raw);
  if (Number.isFinite(numeric) && numeric > 0) return numeric;
  return null;
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower === '127.0.0.1' || lower === '::1' || lower === '0.0.0.0') {
    return true;
  }
  if (/^10\.\d+\.\d+\.\d+$/.test(lower)) return true;
  if (/^192\.168\.\d+\.\d+$/.test(lower)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(lower)) return true;
  if (/^169\.254\.\d+\.\d+$/.test(lower)) return true;
  return false;
}

function validatePublicUrl(rawUrl: string): { valid: boolean; reason?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { valid: true };
  if (UNSAFE_SCHEME_REGEX.test(trimmed)) {
    return { valid: false, reason: 'Unsafe or non-web URL scheme is rejected by external APIs.' };
  }
  try {
    const parsed = new URL(trimmed.startsWith('www.') ? `https://${trimmed}` : trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { valid: false, reason: `Unsupported protocol "${parsed.protocol}"; use https://.` };
    }
    if (isPrivateOrLocalHostname(parsed.hostname)) {
      return {
        valid: false,
        reason: `Private or localhost URL ("${parsed.hostname}") cannot be reached by public social scrapers.`,
      };
    }
    if (!parsed.hostname.includes('.')) {
      return { valid: false, reason: `Invalid public domain "${parsed.hostname}".` };
    }
    return { valid: true };
  } catch {
    return { valid: false, reason: 'Malformed URL format.' };
  }
}

function uppercaseRatio(text: string): number {
  const letters = text.match(/[A-Za-z]/g) || [];
  if (letters.length < 25) return 0;
  const upper = letters.filter((ch) => ch === ch.toUpperCase()).length;
  return upper / letters.length;
}

function buildCombinedText(caption: string, hashtags: string[], cta: string): string {
  const parts: string[] = [];
  if (caption.trim()) parts.push(caption.trim());
  if (cta.trim() && !caption.toLowerCase().includes(cta.trim().toLowerCase())) {
    parts.push(cta.trim());
  }
  const missingInlineTags = hashtags.filter(
    (tag) => !caption.toLowerCase().includes(tag.toLowerCase())
  );
  if (missingInlineTags.length > 0) {
    parts.push(missingInlineTags.join(' '));
  }
  return parts.join('\n\n');
}

function evaluateInstagram(params: {
  caption: string;
  combinedText: string;
  hashtags: string[];
  mentions: string[];
  ctaUrl: string;
  urlsInCaption: string[];
  hasMedia: boolean;
  mediaType: 'image' | 'video' | null;
  mediaFormat: string | null;
  aspectRatio: string | null;
  postType: string;
}): PlatformComplianceResult {
  const issues: ComplianceIssue[] = [];
  let passedChecks = 0;

  const pushIssue = (
    code: string,
    severity: ComplianceSeverity,
    field: ComplianceIssue['field'],
    title: string,
    message: string,
    recommendation: string,
    apiConstraint: string
  ) => {
    issues.push({
      id: `instagram:${code}`,
      code,
      platform: 'instagram',
      platformLabel: PLATFORM_LABELS.instagram,
      severity,
      field,
      title,
      message,
      recommendation,
      apiConstraint,
    });
  };

  // 1. Caption length (2,200 char hard API limit)
  if (params.combinedText.length > INSTAGRAM_CHAR_LIMIT) {
    pushIssue(
      'IG_CAPTION_MAX_LENGTH',
      'blocker',
      'caption',
      'Instagram caption exceeds 2,200-character API limit',
      `Current caption + hashtags is ${params.combinedText.length.toLocaleString()} characters, exceeding Instagram Graph API's 2,200-character maximum by ${params.combinedText.length - INSTAGRAM_CHAR_LIMIT} characters.`,
      'Shorten the caption or reduce hashtags so the combined text stays at or below 2,200 characters.',
      'Instagram Graph API POST /{ig-user-id}/media · caption <= 2,200 chars'
    );
  } else {
    passedChecks += 1;
    if (params.combinedText.length > INSTAGRAM_FOLD_WARNING_CHARS) {
      pushIssue(
        'IG_CAPTION_NEAR_LIMIT',
        'warning',
        'caption',
        'Caption is close to Instagram length cap',
        `Combined text is ${params.combinedText.length.toLocaleString()} / 2,200 characters and will truncate after ~125 characters in feed previews.`,
        'Place your strongest hook and key offer in the first 2 lines.',
        'Instagram feed preview folds after ~125 chars'
      );
    }
  }

  // 2. Empty caption warning
  if (!params.caption.trim()) {
    pushIssue(
      'IG_EMPTY_CAPTION',
      'warning',
      'caption',
      'Caption is empty',
      'Instagram posts without a caption reduce discovery and guest context.',
      'Add a concise Tamil/English caption describing the dish, timing, or offer.',
      'Instagram engagement best practice'
    );
  } else {
    passedChecks += 1;
  }

  // 3. Hashtag limit (30 max hard limit; <=5 recommended)
  if (params.hashtags.length > INSTAGRAM_MAX_HASHTAGS) {
    pushIssue(
      'IG_HASHTAG_LIMIT',
      'blocker',
      'hashtags',
      'Too many hashtags for Instagram API',
      `Found ${params.hashtags.length} hashtags. Instagram Graph API rejects posts with more than 30 hashtags.`,
      'Trim the hashtag list to 3–5 focused local food & neighborhood tags (maximum 30).',
      'Instagram Graph API · max 30 hashtags per caption'
    );
  } else {
    passedChecks += 1;
    if (params.hashtags.length > INSTAGRAM_RECOMMENDED_HASHTAGS) {
      pushIssue(
        'IG_HASHTAG_EXCESS',
        'warning',
        'hashtags',
        'More than 5 hashtags may limit Instagram reach',
        `Post uses ${params.hashtags.length} hashtags. Current Instagram ranking guidance favors 3–5 highly relevant tags.`,
        'Keep your top 5 location and cuisine hashtags and remove generic filler tags.',
        'Instagram distribution guidance · 3–5 targeted hashtags'
      );
    }
  }

  // 4. Mentions limit (20 max)
  if (params.mentions.length > INSTAGRAM_MAX_MENTIONS) {
    pushIssue(
      'IG_MENTION_LIMIT',
      'blocker',
      'caption',
      'Instagram @mention limit exceeded',
      `Detected ${params.mentions.length} @mentions; Instagram Graph API caps @mentions at 20 per post.`,
      'Remove excess @mentions so there are 20 or fewer.',
      'Instagram Graph API · max 20 @mentions'
    );
  } else {
    passedChecks += 1;
  }

  // 5. Required media container
  if (!params.hasMedia) {
    pushIssue(
      'IG_MEDIA_REQUIRED',
      'blocker',
      'media',
      'Instagram requires an image or video asset',
      'No accepted image or video is attached. Instagram Graph API does not support text-only posts.',
      'Generate or attach an approved JPEG photo (or MP4 Reel) in Content Studio before submitting.',
      'Instagram Graph API POST /{ig-user-id}/media · image_url or video_url required'
    );
  } else {
    passedChecks += 1;
  }

  // 6. Media format compatibility
  if (params.hasMedia && params.mediaFormat) {
    const fmt = params.mediaFormat;
    const isVideo = params.mediaType === 'video' || /reel|video/i.test(params.postType);
    if (isVideo) {
      if (!['mp4', 'mov'].includes(fmt)) {
        pushIssue(
          'IG_VIDEO_FORMAT',
          'blocker',
          'media',
          `Unsupported Instagram video format (.${fmt})`,
          `Instagram Reels/Video API accepts MP4 or MOV containers only; detected "${fmt}".`,
          'Export or regenerate the video asset in MP4 (H.264/AAC) format.',
          'Instagram Graph API Reels/Video · MP4 or MOV only'
        );
      } else {
        passedChecks += 1;
      }
    } else if (!['jpg', 'jpeg'].includes(fmt)) {
      pushIssue(
        'IG_IMAGE_FORMAT',
        'blocker',
        'media',
        `Instagram Graph API requires JPEG images (found ${fmt.toUpperCase()})`,
        `Single-image Instagram publishing via Graph API rejects ${fmt.toUpperCase()} files and requires JPEG.`,
        'Convert or regenerate the creative as JPEG (.jpg) before publishing to Instagram.',
        'Instagram Graph API Image Container · JPEG only (<= 8 MB)'
      );
    } else {
      passedChecks += 1;
    }
  }

  // 7. Aspect ratio check (4:5 = 0.8 to 1.91:1 for feed; 9:16 for Reels)
  const parsedRatio = parseAspectRatio(params.aspectRatio);
  if (params.hasMedia && parsedRatio !== null) {
    const isReel = /reel/i.test(params.postType) || params.mediaType === 'video';
    if (isReel) {
      if (parsedRatio > 0.65) {
        pushIssue(
          'IG_REEL_ASPECT_RATIO',
          'warning',
          'media',
          `Aspect ratio (${params.aspectRatio}) is not vertical 9:16 for Reels`,
          'Instagram Reels render best in 9:16 vertical format; wider assets may be letterboxed or cropped.',
          'Use a 9:16 aspect ratio for Reels creatives.',
          'Instagram Reels API · recommended 9:16 (0.5625)'
        );
      } else {
        passedChecks += 1;
      }
    } else if (parsedRatio < 0.79 || parsedRatio > 1.92) {
      pushIssue(
        'IG_FEED_ASPECT_RATIO',
        'blocker',
        'media',
        `Aspect ratio (${params.aspectRatio}) outside Instagram Feed limits`,
        'Instagram Feed API requires image aspect ratios between 4:5 (0.8) portrait and 1.91:1 landscape.',
        'Switch the image creative to 1:1 square or 4:5 portrait.',
        'Instagram Graph API Feed · aspect ratio 4:5 to 1.91:1'
      );
    } else {
      passedChecks += 1;
    }
  }

  // 8. Raw links in caption warning
  if (params.urlsInCaption.length > 0) {
    pushIssue(
      'IG_UNCLICKABLE_LINK',
      'warning',
      'url',
      'Raw URL in Instagram caption is not clickable',
      'Instagram does not render URLs in captions as clickable links.',
      'Direct guests to "Link in bio" or a WhatsApp keyword instead of pasting raw URLs.',
      'Instagram caption link limitation'
    );
  } else {
    passedChecks += 1;
  }

  // 9. Unsafe URL check if ctaUrl provided
  if (params.ctaUrl) {
    const urlCheck = validatePublicUrl(params.ctaUrl);
    if (!urlCheck.valid) {
      pushIssue(
        'IG_UNSAFE_URL',
        'blocker',
        'url',
        'Invalid or unsafe CTA URL',
        urlCheck.reason || 'CTA URL is not a valid public URL.',
        'Provide a valid public https:// destination URL.',
        'Meta API URL validation'
      );
    }
  }

  const blockersCount = issues.filter((i) => i.severity === 'blocker').length;
  const warningsCount = issues.filter((i) => i.severity === 'warning').length;
  const status: ComplianceOverallStatus =
    blockersCount > 0 ? 'blocked' : warningsCount > 0 ? 'warnings' : 'passed';

  return {
    platform: 'instagram',
    platformLabel: PLATFORM_LABELS.instagram,
    status,
    blockersCount,
    warningsCount,
    passedChecksCount: passedChecks,
    metrics: {
      characterCount: params.combinedText.length,
      characterLimit: INSTAGRAM_CHAR_LIMIT,
      hashtagCount: params.hashtags.length,
      hashtagLimit: INSTAGRAM_MAX_HASHTAGS,
      mentionCount: params.mentions.length,
      hasMedia: params.hasMedia,
      mediaFormat: params.mediaFormat,
      aspectRatio: params.aspectRatio,
    },
    issues,
  };
}

function evaluateFacebook(params: {
  caption: string;
  combinedText: string;
  hashtags: string[];
  mentions: string[];
  ctaUrl: string;
  urlsInCaption: string[];
  hasMedia: boolean;
  mediaType: 'image' | 'video' | null;
  mediaFormat: string | null;
  aspectRatio: string | null;
}): PlatformComplianceResult {
  const issues: ComplianceIssue[] = [];
  let passedChecks = 0;

  const pushIssue = (
    code: string,
    severity: ComplianceSeverity,
    field: ComplianceIssue['field'],
    title: string,
    message: string,
    recommendation: string,
    apiConstraint: string
  ) => {
    issues.push({
      id: `facebook:${code}`,
      code,
      platform: 'facebook',
      platformLabel: PLATFORM_LABELS.facebook,
      severity,
      field,
      title,
      message,
      recommendation,
      apiConstraint,
    });
  };

  // 1. Empty post check
  if (!params.combinedText.trim() && !params.hasMedia && !params.ctaUrl) {
    pushIssue(
      'FB_EMPTY_POST',
      'blocker',
      'caption',
      'Facebook post has no message, link, or media',
      'Facebook Graph API requires at least a message, link, or attached media asset.',
      'Add a caption or attach an approved photo before submitting for approval.',
      'Facebook Graph API POST /{page-id}/feed · message or media required'
    );
  } else {
    passedChecks += 1;
  }

  // 2. Character limit (63,206 max)
  if (params.combinedText.length > FACEBOOK_CHAR_LIMIT) {
    pushIssue(
      'FB_MESSAGE_MAX_LENGTH',
      'blocker',
      'caption',
      'Facebook post exceeds 63,206-character API limit',
      `Post text is ${params.combinedText.length.toLocaleString()} characters, exceeding Facebook's 63,206-character cap.`,
      'Condense the copy well below 63,206 characters.',
      'Facebook Graph API · message <= 63,206 chars'
    );
  } else {
    passedChecks += 1;
    if (params.combinedText.length > FACEBOOK_TRUNCATION_WARNING_CHARS) {
      pushIssue(
        'FB_TRUNCATION_WARNING',
        'warning',
        'caption',
        'Long Facebook copy will collapse behind "See more"',
        `Message is ${params.combinedText.length.toLocaleString()} characters. Facebook collapses feed posts beyond ~480 characters.`,
        'Front-load the dish highlight, timing, and offer within the opening 2–3 sentences.',
        'Facebook feed readability · ~480 char preview window'
      );
    }
  }

  // 3. Hashtag density
  if (params.hashtags.length > FACEBOOK_RECOMMENDED_HASHTAGS) {
    pushIssue(
      'FB_HASHTAG_EXCESS',
      'warning',
      'hashtags',
      'Excessive hashtags for Facebook Page post',
      `Detected ${params.hashtags.length} hashtags. Facebook posts with more than 10 hashtags can look promotional/spammy.`,
      'Trim to 2–5 clean local or seasonal hashtags.',
      'Meta Pages best practice · <= 10 hashtags'
    );
  } else {
    passedChecks += 1;
  }

  // 4. Engagement-bait policy warning
  if (ENGAGEMENT_BAIT_REGEX.test(params.combinedText)) {
    pushIssue(
      'FB_ENGAGEMENT_BAIT',
      'warning',
      'policy',
      'Potential Meta engagement-bait phrasing detected',
      'Phrases asking users to "tag friends", "like and share to win", or "comment to win" are penalized by Meta feed ranking.',
      'Replace with a genuine hospitality prompt (e.g. "Which filter coffee pairing is your evening favorite?").',
      'Meta Feed Integrity · Engagement Bait demotion policy'
    );
  } else {
    passedChecks += 1;
  }

  // 5. Media format validation
  if (params.hasMedia && params.mediaFormat) {
    const allowedImage = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'tiff', 'webp'];
    const allowedVideo = ['mp4', 'mov', 'avi', 'mkv'];
    const isVideo = params.mediaType === 'video';
    const valid = isVideo
      ? allowedVideo.includes(params.mediaFormat)
      : allowedImage.includes(params.mediaFormat);
    if (!valid) {
      pushIssue(
        'FB_MEDIA_FORMAT',
        'blocker',
        'media',
        `Unsupported Facebook media format (.${params.mediaFormat})`,
        `Facebook Graph API does not accept .${params.mediaFormat} for ${isVideo ? 'video' : 'photo'} uploads.`,
        isVideo ? 'Use MP4 or MOV video format.' : 'Use JPEG or PNG image format.',
        'Facebook Graph API /{page-id}/photos & /videos supported formats'
      );
    } else {
      passedChecks += 1;
    }
  }

  // 6. URL validation across CTA & inline caption URLs
  const allUrls = [
    ...(params.ctaUrl ? [params.ctaUrl] : []),
    ...params.urlsInCaption,
  ];
  let urlHasBlocker = false;
  if (UNSAFE_SCHEME_REGEX.test(params.combinedText)) {
    urlHasBlocker = true;
    pushIssue(
      'FB_UNSAFE_URL_SCHEME',
      'blocker',
      'url',
      'Unsafe URL scheme found in Facebook post',
      'Detected a disallowed scheme (javascript:, data:, or file:) in post copy.',
      'Remove unsafe links and use only public https:// URLs.',
      'Facebook Graph API · public HTTP/HTTPS links only'
    );
  }
  for (const url of allUrls) {
    const check = validatePublicUrl(url);
    if (!check.valid) {
      urlHasBlocker = true;
      pushIssue(
        'FB_INVALID_URL',
        'blocker',
        'url',
        'Link rejected by Facebook URL scraper',
        `${check.reason || 'Invalid URL'} (${url.slice(0, 80)})`,
        'Replace with a publicly accessible https:// page URL.',
        'Facebook Graph API · valid public link target'
      );
      break;
    }
  }
  if (!urlHasBlocker) passedChecks += 1;

  const blockersCount = issues.filter((i) => i.severity === 'blocker').length;
  const warningsCount = issues.filter((i) => i.severity === 'warning').length;
  const status: ComplianceOverallStatus =
    blockersCount > 0 ? 'blocked' : warningsCount > 0 ? 'warnings' : 'passed';

  return {
    platform: 'facebook',
    platformLabel: PLATFORM_LABELS.facebook,
    status,
    blockersCount,
    warningsCount,
    passedChecksCount: passedChecks,
    metrics: {
      characterCount: params.combinedText.length,
      characterLimit: FACEBOOK_CHAR_LIMIT,
      hashtagCount: params.hashtags.length,
      hashtagLimit: null,
      mentionCount: params.mentions.length,
      hasMedia: params.hasMedia,
      mediaFormat: params.mediaFormat,
      aspectRatio: params.aspectRatio,
    },
    issues,
  };
}

function evaluateGoogleBusiness(params: {
  caption: string;
  combinedText: string;
  hashtags: string[];
  mentions: string[];
  ctaUrl: string;
  urlsInCaption: string[];
  hasMedia: boolean;
  mediaType: 'image' | 'video' | null;
  mediaFormat: string | null;
  aspectRatio: string | null;
}): PlatformComplianceResult {
  const issues: ComplianceIssue[] = [];
  let passedChecks = 0;

  const pushIssue = (
    code: string,
    severity: ComplianceSeverity,
    field: ComplianceIssue['field'],
    title: string,
    message: string,
    recommendation: string,
    apiConstraint: string
  ) => {
    issues.push({
      id: `google_business:${code}`,
      code,
      platform: 'google_business',
      platformLabel: PLATFORM_LABELS.google_business,
      severity,
      field,
      title,
      message,
      recommendation,
      apiConstraint,
    });
  };

  // 1. Required summary text
  if (!params.combinedText.trim()) {
    pushIssue(
      'GBP_EMPTY_SUMMARY',
      'blocker',
      'caption',
      'Google Business post summary is empty',
      'Google Business Profile localPosts.create requires non-empty summary text.',
      'Write a clear 150–300 character update highlighting the menu item, offer, or café event.',
      'Google Business Profile API localPosts · summary required'
    );
  } else {
    passedChecks += 1;
  }

  // 2. Hard 1,500-character limit
  if (params.combinedText.length > GBP_CHAR_LIMIT) {
    pushIssue(
      'GBP_SUMMARY_MAX_LENGTH',
      'blocker',
      'caption',
      'Google Business post exceeds 1,500-character API limit',
      `Combined summary is ${params.combinedText.length.toLocaleString()} characters, exceeding Google Business Profile's strict 1,500-character ceiling by ${params.combinedText.length - GBP_CHAR_LIMIT} characters.`,
      'Trim the post summary to 1,500 characters or fewer (ideally 150–300 chars for Maps cards).',
      'Google Business Profile API localPosts · summary <= 1,500 chars'
    );
  } else {
    passedChecks += 1;
    if (params.combinedText.length > GBP_PREVIEW_WARNING_CHARS) {
      pushIssue(
        'GBP_PREVIEW_TRUNCATION',
        'warning',
        'caption',
        'Google Maps card truncates text after ~300 characters',
        `Post is ${params.combinedText.length.toLocaleString()} characters. Only the opening ~300 characters show before guests tap to expand.`,
        'Lead with the core menu item, offer dates, and location cue in the first 250 characters.',
        'Google Search/Maps Local Post preview · ~300 chars'
      );
    }
  }

  // 3. Embedded phone number policy blocker (Google auto-rejects phone numbers in GBP post body)
  if (PHONE_NUMBER_REGEX.test(params.caption)) {
    pushIssue(
      'GBP_PHONE_NUMBER_POLICY',
      'blocker',
      'policy',
      'Phone number detected in Google Business post text',
      'Google Business Profile automatically rejects local posts that include phone numbers directly in the summary body.',
      'Remove the phone number from the caption text and use the official "Call Now" CTA button instead.',
      'Google Business Profile Posts Policy · no phone numbers in summary body'
    );
  } else {
    passedChecks += 1;
  }

  // 4. Raw URLs in summary body warning
  if (params.urlsInCaption.length > 0) {
    pushIssue(
      'GBP_RAW_URL_IN_TEXT',
      'warning',
      'url',
      'Raw URL placed inside Google Business post body',
      'Google Business Profile discourages inline URLs in post text and frequently flags them as spam.',
      'Move the link into the structured Call-to-Action URL field instead of the caption text.',
      'Google Business Profile API · use callToAction.url instead of inline links'
    );
  } else {
    passedChecks += 1;
  }

  // 5. CTA URL check
  if (params.ctaUrl) {
    const check = validatePublicUrl(params.ctaUrl);
    if (!check.valid) {
      pushIssue(
        'GBP_INVALID_CTA_URL',
        'blocker',
        'url',
        'Invalid Google Business CTA URL',
        check.reason || 'GBP callToAction.url must be a valid public HTTPS URL.',
        'Provide a valid public https:// URL for the Call-to-Action button.',
        'Google Business Profile API · callToAction.url must be public HTTP/HTTPS'
      );
    } else {
      passedChecks += 1;
    }
  }

  // 6. Hashtag spam check
  if (params.hashtags.length > GBP_RECOMMENDED_HASHTAGS) {
    pushIssue(
      'GBP_HASHTAG_SPAM',
      'warning',
      'hashtags',
      'Excessive hashtags in Google Business post',
      `Detected ${params.hashtags.length} hashtags. Google Business Profile does not index hashtags and may reject posts with hashtag stuffing.`,
      'Remove hashtags (or keep <= 3 subtle brand/location terms) for Google Business updates.',
      'Google Business Profile quality guidelines · avoid hashtag stuffing'
    );
  } else {
    passedChecks += 1;
  }

  // 7. Media format check (JPG or PNG only for GBP photo uploads)
  if (params.hasMedia && params.mediaFormat && params.mediaType !== 'video') {
    if (!['jpg', 'jpeg', 'png'].includes(params.mediaFormat)) {
      pushIssue(
        'GBP_MEDIA_FORMAT',
        'blocker',
        'media',
        `Unsupported Google Business image format (.${params.mediaFormat})`,
        `Google Business Profile media API accepts JPG or PNG images only; detected "${params.mediaFormat.toUpperCase()}".`,
        'Convert or regenerate the visual as JPG or PNG (recommended 4:3, min 720×540 px).',
        'Google Business Profile Media API · JPG or PNG only (10 KB – 5 MB)'
      );
    } else {
      passedChecks += 1;
    }
  }

  // 8. ALL CAPS moderation check
  if (uppercaseRatio(params.caption) > 0.35) {
    pushIssue(
      'GBP_ALL_CAPS_SHOUTING',
      'warning',
      'policy',
      'High proportion of ALL CAPS text may trigger Google moderation',
      'More than 35% of alphabetic characters in the caption are uppercase, which Google spam filters often flag.',
      'Use natural sentence or title case instead of ALL CAPS.',
      'Google Business Profile content quality guidelines'
    );
  } else {
    passedChecks += 1;
  }

  const blockersCount = issues.filter((i) => i.severity === 'blocker').length;
  const warningsCount = issues.filter((i) => i.severity === 'warning').length;
  const status: ComplianceOverallStatus =
    blockersCount > 0 ? 'blocked' : warningsCount > 0 ? 'warnings' : 'passed';

  return {
    platform: 'google_business',
    platformLabel: PLATFORM_LABELS.google_business,
    status,
    blockersCount,
    warningsCount,
    passedChecksCount: passedChecks,
    metrics: {
      characterCount: params.combinedText.length,
      characterLimit: GBP_CHAR_LIMIT,
      hashtagCount: params.hashtags.length,
      hashtagLimit: GBP_RECOMMENDED_HASHTAGS,
      mentionCount: params.mentions.length,
      hasMedia: params.hasMedia,
      mediaFormat: params.mediaFormat,
      aspectRatio: params.aspectRatio,
    },
    issues,
  };
}

/**
 * Compliance Validator Agent:
 * Intercepts content before it hits the Approval Centre, checking against the latest
 * Facebook Graph API, Instagram Graph API, and Google Business Profile API constraints.
 */
export function validateContentCompliance(
  input: ComplianceValidationInput
): ComplianceValidationReport {
  const checkedAt = new Date().toISOString();
  const platforms = resolveCompliancePlatforms(input.platform, input.platforms);

  const caption = String(input.caption || '');
  const cta = String(input.cta || '');
  const ctaUrl = String(input.ctaUrl || '').trim();
  const hashtags = extractHashtags(caption, input.hashtags);
  const mentions = extractMentions(caption);
  const combinedText = buildCombinedText(caption, hashtags, cta);
  const urlsInCaption = caption.match(URL_REGEX) || [];

  const hasMedia = Boolean(input.hasMedia || (input.mediaUrl && input.mediaUrl.trim()));
  const mediaType: 'image' | 'video' | null =
    input.mediaType || (/reel|video/i.test(String(input.postType || input.platform || '')) ? 'video' : hasMedia ? 'image' : null);
  const mediaFormat = inferMediaFormat(input.mediaFormat, input.mediaUrl);
  const aspectRatio = input.aspectRatio ? String(input.aspectRatio).trim() : null;
  const postType = String(input.postType || input.platform || 'Post');

  const platformResults: PlatformComplianceResult[] = [];

  for (const platform of platforms) {
    if (platform === 'instagram') {
      platformResults.push(
        evaluateInstagram({
          caption,
          combinedText,
          hashtags,
          mentions,
          ctaUrl,
          urlsInCaption,
          hasMedia,
          mediaType,
          mediaFormat,
          aspectRatio,
          postType,
        })
      );
    } else if (platform === 'facebook') {
      platformResults.push(
        evaluateFacebook({
          caption,
          combinedText,
          hashtags,
          mentions,
          ctaUrl,
          urlsInCaption,
          hasMedia,
          mediaType,
          mediaFormat,
          aspectRatio,
        })
      );
    } else if (platform === 'google_business') {
      platformResults.push(
        evaluateGoogleBusiness({
          caption,
          combinedText,
          hashtags,
          mentions,
          ctaUrl,
          urlsInCaption,
          hasMedia,
          mediaType,
          mediaFormat,
          aspectRatio,
        })
      );
    }
  }

  // Cross-platform prohibited claim hygiene warning (attached once to primary evaluated platform)
  if (PROHIBITED_CLAIMS_REGEX.test(combinedText) && platformResults.length > 0) {
    const primary = platformResults[0];
    primary.issues.push({
      id: `${primary.platform}:POLICY_PROHIBITED_CLAIMS`,
      code: 'POLICY_PROHIBITED_CLAIMS',
      platform: primary.platform,
      platformLabel: primary.platformLabel,
      severity: 'warning',
      field: 'policy',
      title: 'Potentially restricted promotional or health claim',
      message:
        'Copy contains absolute medical/cure or misleading giveaway language that Meta and Google ad/content reviewers frequently restrict.',
      recommendation:
        'Describe traditional ingredients and taste authentically without absolute health cure or deceptive giveaway guarantees.',
      apiConstraint: 'Meta & Google Advertising/Business Content Policies',
    });
    primary.warningsCount += 1;
    if (primary.status === 'passed') primary.status = 'warnings';
  }

  const allIssues = platformResults
    .flatMap((r) => r.issues)
    .sort((a, b) => {
      if (a.severity === b.severity) return a.platform.localeCompare(b.platform);
      return a.severity === 'blocker' ? -1 : 1;
    });

  const blockersCount = allIssues.filter((i) => i.severity === 'blocker').length;
  const warningsCount = allIssues.filter((i) => i.severity === 'warning').length;
  const passedChecksCount = platformResults.reduce((acc, r) => acc + r.passedChecksCount, 0);

  const status: ComplianceOverallStatus =
    blockersCount > 0 ? 'blocked' : warningsCount > 0 ? 'warnings' : 'passed';

  const platformNames = platformResults.map((r) => r.platformLabel).join(', ');
  const summary =
    status === 'blocked'
      ? `Compliance Validator intercepted this draft: ${blockersCount} API blocker${blockersCount === 1 ? '' : 's'}${warningsCount > 0 ? ` and ${warningsCount} warning${warningsCount === 1 ? '' : 's'}` : ''} across ${platformNames}. Resolve blockers before entering Approval Centre.`
      : status === 'warnings'
        ? `Compliance Validator passed with ${warningsCount} warning${warningsCount === 1 ? '' : 's'} across ${platformNames}. Highlighted for owner review.`
        : `All API compliance checks passed for ${platformNames}. Ready for Approval Centre.`;

  return {
    agentName: 'ComplianceValidatorAgent',
    checkedAt,
    status,
    canEnterApprovalCentre: blockersCount === 0,
    evaluatedPlatforms: platforms,
    blockersCount,
    warningsCount,
    passedChecksCount,
    summary,
    platformResults,
    issues: allIssues,
  };
}
