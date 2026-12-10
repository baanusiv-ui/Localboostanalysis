import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  CheckCircle2,
  Facebook,
  Instagram,
  MessageCircle,
  Sparkles,
  Send,
  Calendar,
  Clock,
  Star,
  MessageSquare,
  RefreshCw,
  AlertTriangle,
  ThumbsUp,
  ThumbsDown,
  Lightbulb,
  Image as ImageIcon,
  Download,
  Trash2,
  Play,
  Loader2,
  Quote,
  Settings,
  ArrowRight,
  ExternalLink,
  Receipt,
  Phone,
  Plus,
  Lock,
  KeyRound,
} from 'lucide-react';
import {
  META_APP_ID,
  WHATSAPP_META_APP_ID,
  WHATSAPP_WABA_ID,
  WHATSAPP_PHONE_NUMBER_ID,
  WHATSAPP_GRAPH_API_VERSION,
  APP_ORIGIN,
  WHATSAPP_DEV_CONSOLE_URL,
  GROWTH_SUITE_RECEIPTS_KEY,
  GrowthSuiteCredentials,
  GrowthSuiteFeedbackItem,
  ScheduledGrowthPost,
  loadGrowthSuiteCredentials,
  saveGrowthSuiteCredentials,
  loadScheduledGrowthPosts,
  saveScheduledGrowthPosts,
  publishToFacebookFeed,
  publishFacebookPhotoBlob,
  publishToInstagramMedia,
  fetchFacebookRatingsAndCommentsDirect,
  fetchInstagramCommentsDirect,
  postDirectPlatformReply,
  formatIndianWhatsAppNumber,
  buildWhatsAppReceiptText,
  buildWhatsAppWaMeLink,
  sendWhatsAppReceiptDirect,
  bindWhatsAppToCredentials,
  analyzeFeedbackClientSide,
  generateReplyClientSide,
  generateCaptionClientSide,
} from '../../lib/growthSuiteClient';
import { OneClickChannelConnections } from '../OneClickChannelConnections';

interface MetaGmbGrowthSuiteModuleProps {
  workspace?: {
    restaurant?: {
      id?: string | number;
      name?: string;
    };
  };
  restaurantId?: string | number;
  businessName?: string;
}

type SuiteTab = 'connections' | 'publish' | 'whatsapp' | 'reviews';

interface GrowthSuiteAiAnalysisView {
  totalAnalyzed: number;
  overallRating: number;
  positivePct: number;
  neutralPct: number;
  negativePct: number;
  topPraise: string[];
  topPainPoints: string[];
  actionableImprovements: string[];
}

interface SentReceiptRecord {
  id: string;
  customerName: string;
  customerPhone: string;
  formattedPhone: string;
  receiptNumber: string;
  itemsSummary: string;
  totalAmountInr: string;
  paymentMethod: string;
  messageId?: string;
  sentVia: 'cloud_api' | 'wa_me';
  sentAt: string;
}

const PAANAGAM_MENU_PRESETS = [
  { label: 'Karupatti Filter Coffee', price: 60 },
  { label: 'Paanagam Traditional Jaggery Drink', price: 80 },
  { label: 'Signature Bun Muska', price: 75 },
  { label: 'Kambu & Ragi Millet Snacks', price: 95 },
  { label: 'Sukku Malli Kaapi', price: 55 },
  { label: 'Elaneer Payasam', price: 120 },
];

export const MetaGmbGrowthSuiteModule: React.FC<MetaGmbGrowthSuiteModuleProps> = ({
  workspace,
  restaurantId: propRestaurantId,
  businessName: propBusinessName,
}) => {
  const restaurantId = String(propRestaurantId ?? workspace?.restaurant?.id ?? '1');
  const businessName =
    propBusinessName || workspace?.restaurant?.name || 'Paanagam — The Karupatti Coffee';
  const [activeTab, setActiveTab] = useState<SuiteTab>('connections');

  // Credentials state persisted in localStorage
  const [creds, setCreds] = useState<GrowthSuiteCredentials>(() => loadGrowthSuiteCredentials());

  const updateCreds = useCallback((next: GrowthSuiteCredentials) => {
    setCreds(next);
    saveGrowthSuiteCredentials(next);
  }, []);

  const fbConnected = Boolean(creds.metaConnected && creds.facebookPageId);
  const igConnected = Boolean(creds.metaConnected && creds.instagramBusinessId);

  // Multi-Channel Publishing & Free Scheduler State (Meta ONLY: Facebook & Instagram)
  const [postCaption, setPostCaption] = useState('');
  const [postImageUrl, setPostImageUrl] = useState('');
  const [targetFb, setTargetFb] = useState(true);
  const [targetIg, setTargetIg] = useState(true);
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduledDateTime, setScheduledDateTime] = useState('');
  const [publishingNow, setPublishingNow] = useState(false);
  const [publishLog, setPublishLog] = useState<
    Array<{ channel: string; ok: boolean; text: string }>
  >([]);
  const [scheduledPosts, setScheduledPosts] = useState<ScheduledGrowthPost[]>(() =>
    loadScheduledGrowthPosts()
  );
  const [aiCaptionPrompt, setAiCaptionPrompt] = useState('');
  const [generatingCaption, setGeneratingCaption] = useState(false);

  // Review Quote Card Generator (HTML5 Canvas)
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [showQuoteGenerator, setShowQuoteGenerator] = useState(false);
  const [quoteText, setQuoteText] = useState(
    'Authentic Karupatti filter coffee & warm traditional hospitality in the heart of Coimbatore! Must try their signature Paanagam and hot bun muska.'
  );
  const [quoteAuthor, setQuoteAuthor] = useState('Karthik S. • Verified Meta Guest');
  const [quoteRating, setQuoteRating] = useState(5);
  const [quoteTheme, setQuoteTheme] = useState<'espresso' | 'terracotta' | 'emerald'>('espresso');
  const [useCanvasForFbUpload, setUseCanvasForFbUpload] = useState(false);

  // WhatsApp Receipt Sender State (Paanagam Messaging App 2778182889262054, WABA 1153607770460877 & Phone ID 1538899789298059)
  const [inlineWaToken, setInlineWaToken] = useState<string>(() => creds.whatsappAccessToken || '');
  const [customerPhone, setCustomerPhone] = useState('9876543210');
  const [customerName, setCustomerName] = useState('Arun Kumar');
  const [receiptNumber, setReceiptNumber] = useState(
    () => `PNG-${Math.floor(1000 + Math.random() * 9000)}`
  );
  const [receiptItems, setReceiptItems] = useState(
    '2x Karupatti Filter Coffee (₹120)\n1x Paanagam Traditional Jaggery Drink (₹80)\n1x Signature Bun Muska (₹75)'
  );
  const [receiptTotalInr, setReceiptTotalInr] = useState('275');
  const [paymentMethod, setPaymentMethod] = useState('UPI / GPay');
  const [receiptCustomNote, setReceiptCustomNote] = useState(
    'நன்றி! Thank you for visiting Paanagam! Show this WhatsApp receipt on your next visit for 10% off.'
  );
  const [sendingReceipt, setSendingReceipt] = useState(false);
  const [receiptAlert, setReceiptAlert] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [sentReceipts, setSentReceipts] = useState<SentReceiptRecord[]>(() => {
    try {
      const raw = localStorage.getItem(GROWTH_SUITE_RECEIPTS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    if (creds.whatsappAccessToken && !inlineWaToken) {
      setInlineWaToken(creds.whatsappAccessToken);
    }
  }, [creds.whatsappAccessToken]);

  const saveReceiptsHistory = (next: SentReceiptRecord[]) => {
    setSentReceipts(next);
    try {
      localStorage.setItem(GROWTH_SUITE_RECEIPTS_KEY, JSON.stringify(next.slice(0, 25)));
    } catch {
      // ignore storage errors
    }
  };

  // Reviews & AI Sentiment Analysis State (Facebook & Instagram ONLY — Client-Side Only)
  const [reviews, setReviews] = useState<GrowthSuiteFeedbackItem[]>([]);
  const [fetchingReviews, setFetchingReviews] = useState(false);
  const [reviewsError, setReviewsError] = useState<string | null>(null);
  const [platformNotice, setPlatformNotice] = useState<string[]>([]);
  const [reviewPlatformFilter, setReviewPlatformFilter] = useState<
    'ALL' | 'facebook' | 'instagram'
  >('ALL');
  const [runningAiAnalysis, setRunningAiAnalysis] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState<GrowthSuiteAiAnalysisView | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [generatingReplyFor, setGeneratingReplyFor] = useState<string | null>(null);
  const [postingReplyFor, setPostingReplyFor] = useState<string | null>(null);
  const [replyStatusMsg, setReplyStatusMsg] = useState<
    Record<string, { ok: boolean; text: string }>
  >({});

  // Draw HTML5 Canvas Review Quote Card whenever quote parameters change
  const drawQuoteCard = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = 1080;
    const height = 1080;
    canvas.width = width;
    canvas.height = height;

    const themes = {
      espresso: { bg1: '#1C1410', bg2: '#3B2314', accent: '#F59E0B', text: '#FFFBEB' },
      terracotta: { bg1: '#7C2D12', bg2: '#431407', accent: '#FBBF24', text: '#FFF7ED' },
      emerald: { bg1: '#064E3B', bg2: '#022C22', accent: '#34D399', text: '#ECFDF5' },
    };
    const theme = themes[quoteTheme];

    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, theme.bg1);
    grad.addColorStop(1, theme.bg2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = theme.accent;
    ctx.globalAlpha = 0.25;
    ctx.lineWidth = 4;
    ctx.strokeRect(64, 64, width - 128, height - 128);
    ctx.globalAlpha = 1;

    ctx.fillStyle = theme.accent;
    ctx.font = 'bold 34px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText(businessName.toUpperCase(), width / 2, 165);

    ctx.font = '56px sans-serif';
    const stars = '★'.repeat(Math.max(1, Math.min(5, quoteRating)));
    ctx.fillText(stars, width / 2, 265);

    ctx.fillStyle = theme.text;
    ctx.font = 'italic 44px Georgia, serif';
    const maxWidth = width - 240;
    const words = `"${quoteText.trim()}"`.split(' ');
    const lines: string[] = [];
    let currentLine = '';

    for (const word of words) {
      const testLine = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(testLine).width > maxWidth && currentLine) {
        lines.push(currentLine);
        currentLine = word;
      } else {
        currentLine = testLine;
      }
    }
    if (currentLine) lines.push(currentLine);

    const lineHeight = 64;
    const startY = Math.max(360, 540 - (lines.length * lineHeight) / 2);
    lines.slice(0, 8).forEach((line, i) => {
      ctx.fillText(line, width / 2, startY + i * lineHeight);
    });

    ctx.fillStyle = theme.accent;
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(`— ${quoteAuthor}`, width / 2, height - 190);

    ctx.fillStyle = theme.text;
    ctx.globalAlpha = 0.65;
    ctx.font = '24px sans-serif';
    ctx.fillText('Authentic Traditional Hospitality • Coimbatore', width / 2, height - 125);
    ctx.globalAlpha = 1;
  }, [quoteText, quoteAuthor, quoteRating, quoteTheme, businessName]);

  useEffect(() => {
    if (showQuoteGenerator || activeTab === 'publish') {
      drawQuoteCard();
    }
  }, [showQuoteGenerator, activeTab, drawQuoteCard]);

  // Execute a scheduled post item (Facebook & Instagram — Client-Side Graph API Only)
  const executeScheduledPost = useCallback(async (post: ScheduledGrowthPost) => {
    const currentCreds = loadGrowthSuiteCredentials();
    const errors: string[] = [];
    let anySuccess = false;

    for (const ch of post.channels) {
      if (ch === 'facebook') {
        const res = await publishToFacebookFeed({
          pageId: currentCreds.facebookPageId,
          accessToken: currentCreds.metaAccessToken,
          message: post.message,
          imageUrl: post.imageUrl || undefined,
        });
        if (res.ok) anySuccess = true;
        else errors.push(`FACEBOOK: ${res.errorAlert || 'Failed'}`);
      } else if (ch === 'instagram') {
        const res = await publishToInstagramMedia({
          igUserId: currentCreds.instagramBusinessId,
          accessToken: currentCreds.metaAccessToken,
          caption: post.message,
          imageUrl: post.imageUrl,
        });
        if (res.ok) anySuccess = true;
        else errors.push(`INSTAGRAM: ${res.errorAlert || 'Failed'}`);
      }
    }

    setScheduledPosts((prev) => {
      const updated = prev.map((item) =>
        item.id === post.id
          ? {
              ...item,
              status:
                errors.length === 0 && anySuccess ? ('published' as const) : ('failed' as const),
              errorSummary: errors.length > 0 ? errors.join(' | ') : null,
            }
          : item
      );
      saveScheduledGrowthPosts(updated);
      return updated;
    });
  }, []);

  // Free Browser Scheduler polling every 30 seconds for due posts
  useEffect(() => {
    const checkDuePosts = () => {
      const now = Date.now();
      const currentQueue = loadScheduledGrowthPosts();
      const due = currentQueue.filter(
        (p) => p.status === 'scheduled' && new Date(p.scheduledForIso).getTime() <= now
      );
      due.forEach((post) => {
        executeScheduledPost(post);
      });
    };

    checkDuePosts();
    const timer = setInterval(checkDuePosts, 30000);
    return () => clearInterval(timer);
  }, [executeScheduledPost]);

  // Client-Side AI Caption Writer (Zero External Backend Required)
  const handleGenerateAiCaption = () => {
    const topic =
      aiCaptionPrompt.trim() ||
      postCaption.trim() ||
      'Fresh evening Karupatti Filter Coffee & crispy Vazhaipoo Vadai combo';
    if (!aiCaptionPrompt.trim()) {
      setAiCaptionPrompt(topic);
    }
    setGeneratingCaption(true);
    const caption = generateCaptionClientSide({
      businessName,
      topic,
    });
    setPostCaption(caption);
    setGeneratingCaption(false);
  };

  // Publish Now or Schedule Post (Facebook /{page_id}/feed + native scheduled_publish_time & Instagram /{ig_user_id}/media -> media_publish)
  const handlePublishOrSchedule = async () => {
    if (!postCaption.trim()) {
      setPublishLog([
        { channel: 'Validation', ok: false, text: 'Please enter a post caption before publishing.' },
      ]);
      return;
    }

    const selectedChannels: Array<'facebook' | 'instagram'> = [];
    if (targetFb) selectedChannels.push('facebook');
    if (targetIg) selectedChannels.push('instagram');

    if (selectedChannels.length === 0) {
      setPublishLog([
        {
          channel: 'Validation',
          ok: false,
          text: 'Select at least one Meta channel (Facebook or Instagram).',
        },
      ]);
      return;
    }

    // If Scheduling is enabled
    if (scheduleEnabled) {
      if (!scheduledDateTime) {
        setPublishLog([
          {
            channel: 'Scheduler',
            ok: false,
            text: 'Please pick a future date and time to schedule.',
          },
        ]);
        return;
      }

      const scheduledMs = new Date(scheduledDateTime).getTime();
      const logs: Array<{ channel: string; ok: boolean; text: string }> = [];

      // If Facebook is selected & connected and schedule time is >= 10 mins from now, support native Facebook scheduled_publish_time
      let fbNativelyScheduled = false;
      if (
        targetFb &&
        fbConnected &&
        creds.metaAccessToken &&
        creds.facebookPageId &&
        theScheduledUnixIsNativeEligible(scheduledMs)
      ) {
        setPublishingNow(true);
        const res = await publishToFacebookFeed({
          pageId: creds.facebookPageId,
          accessToken: creds.metaAccessToken,
          message: postCaption.trim(),
          imageUrl: postImageUrl.trim() || undefined,
          scheduledPublishTimeUnix: Math.floor(scheduledMs / 1000),
        });
        setPublishingNow(false);

        if (res.ok) {
          fbNativelyScheduled = true;
          logs.push({
            channel: 'Facebook Page (Native Schedule)',
            ok: true,
            text: `Scheduled directly on Meta Graph API (/{page_id}/feed scheduled_publish_time=${Math.floor(
              scheduledMs / 1000
            )}, ID: ${res.postId}).`,
          });
        } else {
          logs.push({
            channel: 'Facebook Page (Queue Fallback)',
            ok: true,
            text: `Queued in Free Scheduler for ${new Date(scheduledDateTime).toLocaleString()} (${
              res.errorAlert || 'Local queue active'
            }).`,
          });
        }
      }

      const remainingChannels = fbNativelyScheduled
        ? selectedChannels.filter((c) => c !== 'facebook')
        : selectedChannels;

      if (remainingChannels.length > 0) {
        const newPost: ScheduledGrowthPost = {
          id: `sched_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          message: postCaption.trim(),
          imageUrl: postImageUrl.trim(),
          ctaType: 'NONE',
          ctaUrl: '',
          channels: remainingChannels,
          scheduledForIso: new Date(scheduledDateTime).toISOString(),
          createdAtIso: new Date().toISOString(),
          status: 'scheduled',
        };
        const updated = [newPost, ...scheduledPosts];
        setScheduledPosts(updated);
        saveScheduledGrowthPosts(updated);
        logs.push({
          channel: 'Free Scheduler Queue',
          ok: true,
          text: `Scheduled for ${new Date(scheduledDateTime).toLocaleString()} across ${remainingChannels
            .map((c) => c.toUpperCase())
            .join(', ')}.`,
        });
      }

      setPublishLog(logs);
      return;
    }

    setPublishingNow(true);
    const logs: Array<{ channel: string; ok: boolean; text: string }> = [];

    // 1. Facebook Page
    if (targetFb) {
      if (useCanvasForFbUpload && canvasRef.current) {
        const blob = await new Promise<Blob | null>((resolve) =>
          canvasRef.current?.toBlob((b) => resolve(b), 'image/png')
        );
        if (!blob) {
          logs.push({
            channel: 'Facebook Page (Quote Card)',
            ok: false,
            text: 'Could not export Review Quote Card canvas.',
          });
        } else {
          const res = await publishFacebookPhotoBlob({
            pageId: creds.facebookPageId,
            accessToken: creds.metaAccessToken,
            caption: postCaption.trim(),
            imageBlob: blob,
          });
          logs.push({
            channel: 'Facebook Page (Quote Card Photo)',
            ok: res.ok,
            text: res.ok
              ? `Published Review Quote Card photo to ${creds.facebookPageName || creds.facebookPageId} (Post ID: ${res.postId})`
              : res.errorAlert || 'Failed to upload Quote Card photo.',
          });
        }
      } else {
        const res = await publishToFacebookFeed({
          pageId: creds.facebookPageId,
          accessToken: creds.metaAccessToken,
          message: postCaption.trim(),
          imageUrl: postImageUrl.trim() || undefined,
        });
        logs.push({
          channel: 'Facebook Page',
          ok: res.ok,
          text: res.ok
            ? `Published to ${creds.facebookPageName || creds.facebookPageId} (Post ID: ${res.postId})`
            : res.errorAlert || 'Failed to publish to Facebook Page.',
        });
      }
    }

    // 2. Instagram Business
    if (targetIg) {
      const res = await publishToInstagramMedia({
        igUserId: creds.instagramBusinessId,
        accessToken: creds.metaAccessToken,
        caption: postCaption.trim(),
        imageUrl: postImageUrl.trim(),
      });
      logs.push({
        channel: 'Instagram Business',
        ok: res.ok,
        text: res.ok
          ? `Published to ${creds.instagramUsername || creds.instagramBusinessId} (Media ID: ${res.postId})`
          : res.errorAlert || 'Failed to publish to Instagram Business.',
      });
    }

    setPublishLog(logs);
    setPublishingNow(false);
  };

  const handleDeleteScheduledPost = (id: string) => {
    const updated = scheduledPosts.filter((p) => p.id !== id);
    setScheduledPosts(updated);
    saveScheduledGrowthPosts(updated);
  };

  const handleDownloadQuoteCard = () => {
    if (!canvasRef.current) return;
    const url = canvasRef.current.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `paanagam-review-quote-${Date.now()}.png`;
    a.click();
  };

  // Add Quick Menu Preset to WhatsApp Receipt
  const handleAddPresetItem = (item: { label: string; price: number }) => {
    const line = `1x ${item.label} (₹${item.price})`;
    const nextItems = receiptItems.trim() ? `${receiptItems.trim()}\n${line}` : line;
    setReceiptItems(nextItems);
    const currentTotal = Number(receiptTotalInr) || 0;
    setReceiptTotalInr(String(currentTotal + item.price));
  };

  // Save inline WhatsApp token if entered once in the WhatsApp tab
  const handleSaveInlineWaToken = () => {
    const clean = inlineWaToken.trim();
    if (!clean) {
      setReceiptAlert({
        type: 'error',
        text: 'Paste your WhatsApp Access Token from the Meta WhatsApp Dev Console first.',
      });
      return;
    }
    const next = bindWhatsAppToCredentials(creds, {
      accessToken: clean,
      phoneNumberId: WHATSAPP_PHONE_NUMBER_ID,
    });
    updateCreds(next);
    setReceiptAlert({
      type: 'success',
      text: `Saved WhatsApp Access Token in localStorage for Locked WABA ${WHATSAPP_WABA_ID} & Phone ID ${WHATSAPP_PHONE_NUMBER_ID}.`,
    });
  };

  // Build live WhatsApp receipt text & wa.me fallback URL
  const liveFormattedPhone = formatIndianWhatsAppNumber(customerPhone);
  const liveReceiptText = buildWhatsAppReceiptText({
    businessName,
    customerName,
    orderNumber: receiptNumber,
    itemsSummary: receiptItems,
    totalAmount: receiptTotalInr,
    paymentMethod,
    customNote: receiptCustomNote,
  });
  const liveWaMeUrl = buildWhatsAppWaMeLink(customerPhone, liveReceiptText);

  // Send WhatsApp Receipt via Cloud API (POST https://graph.facebook.com/v27.0/1538899789298059/messages)
  const handleSendWhatsAppCloudReceipt = async () => {
    setReceiptAlert(null);

    const activeToken = (creds.whatsappAccessToken || inlineWaToken).trim();
    if (!activeToken) {
      setReceiptAlert({
        type: 'error',
        text: `Paste your WhatsApp Access Token once above (from ${WHATSAPP_DEV_CONSOLE_URL}), or use the Free wa.me link button below.`,
      });
      return;
    }

    if (activeToken !== creds.whatsappAccessToken) {
      updateCreds(
        bindWhatsAppToCredentials(creds, {
          accessToken: activeToken,
          phoneNumberId: WHATSAPP_PHONE_NUMBER_ID,
        })
      );
    }

    setSendingReceipt(true);
    try {
      const res = await sendWhatsAppReceiptDirect({
        phoneNumberId: WHATSAPP_PHONE_NUMBER_ID,
        accessToken: activeToken,
        customerPhone,
        receiptText: liveReceiptText,
      });

      if (!res.ok) {
        setReceiptAlert({
          type: 'error',
          text: res.errorAlert || 'Failed to send WhatsApp Cloud API receipt.',
        });
        return;
      }

      const record: SentReceiptRecord = {
        id: `rcpt_${Date.now()}`,
        customerName,
        customerPhone,
        formattedPhone: res.toPhone,
        receiptNumber,
        itemsSummary: receiptItems,
        totalAmountInr: receiptTotalInr,
        paymentMethod,
        messageId: res.messageId || undefined,
        sentVia: 'cloud_api',
        sentAt: new Date().toISOString(),
      };
      saveReceiptsHistory([record, ...sentReceipts]);
      setReceiptNumber(`PNG-${Math.floor(1000 + Math.random() * 9000)}`);

      setReceiptAlert({
        type: 'success',
        text: `Receipt sent directly via POST https://graph.facebook.com/${WHATSAPP_GRAPH_API_VERSION}/${WHATSAPP_PHONE_NUMBER_ID}/messages to ${res.formattedDisplay}! (Message ID: ${res.messageId})`,
      });
    } catch (err: any) {
      setReceiptAlert({
        type: 'error',
        text: err?.message || 'Failed to send WhatsApp Cloud API receipt.',
      });
    } finally {
      setSendingReceipt(false);
    }
  };

  const handleLogWaMeFallbackClick = () => {
    const record: SentReceiptRecord = {
      id: `rcpt_${Date.now()}`,
      customerName,
      customerPhone,
      formattedPhone: liveFormattedPhone.e164Digits || customerPhone,
      receiptNumber,
      itemsSummary: receiptItems,
      totalAmountInr: receiptTotalInr,
      paymentMethod,
      sentVia: 'wa_me',
      sentAt: new Date().toISOString(),
    };
    saveReceiptsHistory([record, ...sentReceipts]);
    setReceiptAlert({
      type: 'info',
      text: `Opened wa.me receipt link for ${
        liveFormattedPhone.formattedDisplay || customerPhone
      } in a new tab.`,
    });
  };

  // Fetch All Reviews & Comments across Facebook Page & Instagram Business (100% Client-Side Graph API)
  const handleFetchAllReviews = async () => {
    setFetchingReviews(true);
    setReviewsError(null);
    const notices: string[] = [];
    const collected: GrowthSuiteFeedbackItem[] = [];

    // 1. Facebook Page Ratings & Feed Comments
    if (creds.metaAccessToken && creds.facebookPageId) {
      const fbOutcome = await fetchFacebookRatingsAndCommentsDirect({
        pageId: creds.facebookPageId,
        accessToken: creds.metaAccessToken,
      });
      collected.push(...fbOutcome.items);
      notices.push(
        fbOutcome.ok
          ? `Facebook Page: fetched ${fbOutcome.items.length} review(s)/comment(s).`
          : `Facebook Error: ${fbOutcome.errorAlert || 'Failed'}`
      );
    } else {
      notices.push('Facebook: Not connected (click "Continue with Facebook" in Meta Connections).');
    }

    // 2. Instagram Business Media Comments
    if (creds.metaAccessToken && creds.instagramBusinessId) {
      const igOutcome = await fetchInstagramCommentsDirect({
        igUserId: creds.instagramBusinessId,
        accessToken: creds.metaAccessToken,
        ownUsername: creds.instagramUsername,
      });
      collected.push(...igOutcome.items);
      notices.push(
        igOutcome.ok
          ? `Instagram Business: fetched ${igOutcome.items.length} post comment(s).`
          : `Instagram Error: ${igOutcome.errorAlert || 'Failed'}`
      );
    } else {
      notices.push('Instagram: No linked Instagram Business account detected yet.');
    }

    setReviews(collected);
    setPlatformNotice(notices);
    setFetchingReviews(false);
  };

  // Run Client-Side English/Tamil/Tanglish Sentiment Breakdown & Actionable Analysis
  const handleRunAiAnalysis = () => {
    if (reviews.length === 0) {
      setReviewsError(
        'Fetch Facebook & Instagram reviews/comments first before running AI analysis.'
      );
      return;
    }
    setRunningAiAnalysis(true);
    setReviewsError(null);
    const analysis = analyzeFeedbackClientSide(reviews);
    setAiAnalysis(analysis);
    setRunningAiAnalysis(false);
  };

  // Generate Personalized 1-Click Reply Client-Side (English / Tamil / Tanglish aware)
  const handleGenerateAiReply = (review: GrowthSuiteFeedbackItem) => {
    setGeneratingReplyFor(review.id);
    const reply = generateReplyClientSide({
      businessName,
      review,
    });
    setReplyDrafts((prev) => ({
      ...prev,
      [review.id]: reply,
    }));
    setGeneratingReplyFor(null);
  };

  // Post Reply directly via Meta Graph API (Facebook POST /{comment_id}/comments, Instagram POST /{ig_comment_id}/replies)
  const handlePostReplyDirect = async (review: GrowthSuiteFeedbackItem) => {
    const replyText = (replyDrafts[review.id] || '').trim();
    if (!replyText) {
      setReplyStatusMsg((prev) => ({
        ...prev,
        [review.id]: { ok: false, text: 'Generate or write a reply before posting.' },
      }));
      return;
    }

    setPostingReplyFor(review.id);
    try {
      const out = await postDirectPlatformReply({
        item: review,
        replyText,
        creds,
      });

      if (!out.ok) {
        setReplyStatusMsg((prev) => ({
          ...prev,
          [review.id]: { ok: false, text: out.errorAlert || 'Failed to publish reply.' },
        }));
        return;
      }

      setReplyStatusMsg((prev) => ({
        ...prev,
        [review.id]: {
          ok: true,
          text:
            review.platform === 'instagram'
              ? 'Reply published to Instagram comment (POST /{ig_comment_id}/replies)!'
              : 'Reply published to Facebook comment (POST /{comment_id}/comments)!',
        },
      }));

      setReviews((prev) =>
        prev.map((item) => (item.id === review.id ? { ...item, existingReply: replyText } : item))
      );
    } catch (err: any) {
      setReplyStatusMsg((prev) => ({
        ...prev,
        [review.id]: { ok: false, text: err?.message || 'Failed to publish reply via Meta API.' },
      }));
    } finally {
      setPostingReplyFor(null);
    }
  };

  const handleLoadReviewIntoQuoteCard = (review: GrowthSuiteFeedbackItem) => {
    setQuoteText(review.text);
    setQuoteAuthor(`${review.author} • ${review.platform.toUpperCase()}`);
    setQuoteRating(review.rating || 5);
    setShowQuoteGenerator(true);
    setUseCanvasForFbUpload(true);
    setPostCaption(
      `⭐ "${review.text}" — Thank you ${review.author} for the love at ${businessName}! ☕✨ #Paanagam #CustomerLove #KarupattiCoffee #Coimbatore`
    );
    setActiveTab('publish');
  };

  const filteredReviews = reviews.filter((r) =>
    reviewPlatformFilter === 'ALL' ? true : r.platform === reviewPlatformFilter
  );

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-stone-900 via-stone-800 to-amber-950 rounded-3xl p-6 md:p-8 text-white shadow-xl border border-stone-700/60">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-amber-500/20 border border-amber-400/30 text-amber-300 text-xs font-semibold uppercase tracking-wider mb-3">
              <Sparkles className="w-3.5 h-3.5" />
              Meta App {META_APP_ID} • WABA {WHATSAPP_WABA_ID} • Phone ID {WHATSAPP_PHONE_NUMBER_ID}
            </div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight">
              Direct Client-Side Meta Growth Suite
            </h1>
            <p className="text-stone-300 text-sm mt-1.5 max-w-2xl">
              1-click Facebook Page &amp; Instagram Business login (App ID{' '}
              <span className="font-mono text-amber-300">{META_APP_ID}</span>), pre-configured
              WhatsApp Receipt Sender (WABA{' '}
              <span className="font-mono text-emerald-300">{WHATSAPP_WABA_ID}</span> • Phone ID{' '}
              <span className="font-mono text-emerald-300">{WHATSAPP_PHONE_NUMBER_ID}</span>), and
              standalone English/Tamil/Tanglish AI workflows on{' '}
              <span className="font-mono text-stone-200">{APP_ORIGIN}</span>.
            </p>
          </div>

          {/* Live Meta Connection Badges */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-semibold ${
                fbConnected
                  ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                  : 'bg-stone-800/80 border-stone-700 text-stone-400'
              }`}
            >
              <Facebook className="w-4 h-4 text-blue-400" />
              <span>
                Facebook: {fbConnected ? creds.facebookPageName || 'Connected' : 'Not Connected'}
              </span>
              {fbConnected && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
            </div>

            <div
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-semibold ${
                igConnected
                  ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                  : 'bg-stone-800/80 border-stone-700 text-stone-400'
              }`}
            >
              <Instagram className="w-4 h-4 text-pink-400" />
              <span>
                Instagram: {igConnected ? creds.instagramUsername || 'Connected' : 'Not Linked'}
              </span>
              {igConnected && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
            </div>

            <div
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-semibold ${
                creds.whatsappConnected
                  ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                  : 'bg-amber-500/20 border-amber-400/40 text-amber-200'
              }`}
            >
              <MessageCircle className="w-4 h-4 text-emerald-400" />
              <span>WhatsApp Phone ID: {WHATSAPP_PHONE_NUMBER_ID}</span>
              {creds.whatsappConnected && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 mt-6 pt-5 border-t border-stone-700/70">
          <button
            onClick={() => setActiveTab('connections')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all ${
              activeTab === 'connections'
                ? 'bg-amber-500 text-stone-950 shadow-md'
                : 'bg-stone-800/70 text-stone-300 hover:bg-stone-700/70'
            }`}
          >
            <Settings className="w-4 h-4" />
            1. Meta Connections (FB, IG &amp; WhatsApp)
          </button>

          <button
            onClick={() => setActiveTab('publish')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all ${
              activeTab === 'publish'
                ? 'bg-amber-500 text-stone-950 shadow-md'
                : 'bg-stone-800/70 text-stone-300 hover:bg-stone-700/70'
            }`}
          >
            <Send className="w-4 h-4" />
            2. Meta Post Composer &amp; Quote Cards
            {scheduledPosts.filter((p) => p.status === 'scheduled').length > 0 && (
              <span className="px-2 py-0.5 text-xs rounded-md bg-stone-900/30 font-bold">
                {scheduledPosts.filter((p) => p.status === 'scheduled').length}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('whatsapp')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all ${
              activeTab === 'whatsapp'
                ? 'bg-amber-500 text-stone-950 shadow-md'
                : 'bg-stone-800/70 text-stone-300 hover:bg-stone-700/70'
            }`}
          >
            <Receipt className="w-4 h-4" />
            3. WhatsApp Receipts ({WHATSAPP_PHONE_NUMBER_ID})
          </button>

          <button
            onClick={() => setActiveTab('reviews')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all ${
              activeTab === 'reviews'
                ? 'bg-amber-500 text-stone-950 shadow-md'
                : 'bg-stone-800/70 text-stone-300 hover:bg-stone-700/70'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            4. FB &amp; IG Reviews &amp; AI Analysis
            {reviews.length > 0 && (
              <span className="px-2 py-0.5 text-xs rounded-md bg-stone-900/30 font-bold">
                {reviews.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* TAB 1: 1-CLICK META CONNECTIONS (FB, IG & WHATSAPP) */}
      {activeTab === 'connections' && (
        <div className="space-y-6">
          <OneClickChannelConnections
            restaurantId={restaurantId}
            credentials={creds}
            onCredentialsChange={updateCreds}
          />

          <div className="bg-stone-100/80 border border-stone-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="text-xs text-stone-600">
              <span className="font-bold text-stone-800">100% Client-Side Meta SDK/API:</span> All
              tokens and sessions are stored locally in <code className="font-mono">localStorage</code>{' '}
              with zero external backend or Render dependencies.
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setActiveTab('publish')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold hover:bg-stone-800"
              >
                Open Meta Composer <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setActiveTab('whatsapp')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
              >
                Send WhatsApp Receipt <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setActiveTab('reviews')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700"
              >
                Analyze FB &amp; IG Reviews <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: META POST COMPOSER & FREE SCHEDULER (FB & IG) */}
      {activeTab === 'publish' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left 7 cols: Post Composer */}
          <div className="lg:col-span-7 bg-white rounded-3xl border border-stone-200 p-6 shadow-sm space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-stone-900">
                  Meta Post Composer (Facebook &amp; Instagram)
                </h2>
                <p className="text-xs text-stone-500">
                  Publish immediately or schedule to Facebook Page (
                  <code className="font-mono">/{'{page_id}'}/feed</code>) &amp; Instagram Business (
                  <code className="font-mono">/{'{ig_user_id}'}/media</code>)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowQuoteGenerator((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-bold transition-colors"
              >
                <Quote className="w-3.5 h-3.5 text-amber-600" />
                {showQuoteGenerator ? 'Hide Quote Card Studio' : 'Review Quote Card Studio'}
              </button>
            </div>

            {/* AI Caption Writer Bar */}
            <div className="p-3.5 rounded-2xl bg-stone-50 border border-stone-200/80 space-y-2">
              <label className="block text-xs font-bold text-stone-700">
                AI Studio Caption Writer (English / Tamil / Tanglish)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={aiCaptionPrompt}
                  onChange={(e) => setAiCaptionPrompt(e.target.value)}
                  placeholder="e.g., Weekend Karupatti Filter Coffee & hot Vazhaipoo Vadai combo offer..."
                  className="flex-1 px-3 py-2 rounded-xl border border-stone-200 bg-white text-xs text-stone-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
                <button
                  type="button"
                  onClick={handleGenerateAiCaption}
                  disabled={generatingCaption}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold shrink-0 disabled:opacity-50"
                >
                  {generatingCaption ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  )}
                  Generate Caption
                </button>
              </div>
            </div>

            {/* Caption Textarea */}
            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1.5">
                Post Caption / Message
              </label>
              <textarea
                rows={4}
                value={postCaption}
                onChange={(e) => setPostCaption(e.target.value)}
                placeholder="Write your Facebook & Instagram caption with hashtags..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm text-stone-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            {/* Public Image URL Input */}
            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1.5">
                Public Image URL (Required for Instagram <code className="font-mono">/media</code> •
                Optional for Facebook)
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={postImageUrl}
                  onChange={(e) => setPostImageUrl(e.target.value)}
                  placeholder="https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?w=1080&q=80"
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-stone-200 text-xs font-mono text-stone-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
                <button
                  type="button"
                  onClick={() =>
                    setPostImageUrl(
                      'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?w=1080&q=80'
                    )
                  }
                  className="px-3 py-2 rounded-xl border border-stone-200 hover:bg-stone-50 text-xs font-semibold text-stone-700 shrink-0"
                >
                  Use Sample Coffee Photo
                </button>
              </div>
            </div>

            {/* Target Meta Channels Checkboxes */}
            <div>
              <label className="block text-xs font-bold text-stone-700 mb-2">
                Target Meta Channels
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label
                  className={`flex items-center gap-2.5 p-3 rounded-xl border cursor-pointer transition-all ${
                    targetFb
                      ? 'bg-blue-50/70 border-blue-300 text-blue-950'
                      : 'bg-stone-50 border-stone-200 text-stone-600'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={targetFb}
                    onChange={(e) => setTargetFb(e.target.checked)}
                    className="rounded text-blue-600"
                  />
                  <Facebook className="w-4 h-4 text-blue-600 shrink-0" />
                  <div className="text-xs">
                    <div className="font-bold">Facebook Page</div>
                    <div className="text-[10px] opacity-75">
                      {fbConnected ? creds.facebookPageName || 'Connected' : 'Not connected'}
                    </div>
                  </div>
                </label>

                <label
                  className={`flex items-center gap-2.5 p-3 rounded-xl border cursor-pointer transition-all ${
                    targetIg
                      ? 'bg-pink-50/70 border-pink-300 text-pink-950'
                      : 'bg-stone-50 border-stone-200 text-stone-600'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={targetIg}
                    onChange={(e) => setTargetIg(e.target.checked)}
                    className="rounded text-pink-600"
                  />
                  <Instagram className="w-4 h-4 text-pink-600 shrink-0" />
                  <div className="text-xs">
                    <div className="font-bold">Instagram Business</div>
                    <div className="text-[10px] opacity-75">
                      {igConnected ? creds.instagramUsername || 'Connected' : 'Not linked'}
                    </div>
                  </div>
                </label>
              </div>
            </div>

            {/* Schedule Toggle */}
            <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200 space-y-3">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs font-bold text-stone-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={scheduleEnabled}
                    onChange={(e) => setScheduleEnabled(e.target.checked)}
                    className="rounded text-amber-600"
                  />
                  <Calendar className="w-4 h-4 text-amber-600" />
                  Schedule for Later (Native Facebook{' '}
                  <code className="font-mono">scheduled_publish_time</code> + Browser Scheduler)
                </label>
              </div>

              {scheduleEnabled && (
                <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
                  <input
                    type="datetime-local"
                    value={scheduledDateTime}
                    onChange={(e) => setScheduledDateTime(e.target.value)}
                    className="px-3.5 py-2 rounded-xl border border-stone-200 bg-white text-xs font-semibold text-stone-800"
                  />
                  <span className="text-[11px] text-stone-500">
                    Facebook supports native Graph API scheduling (10 mins to 75 days out);
                    Instagram posts run automatically when due.
                  </span>
                </div>
              )}
            </div>

            {/* Publish / Schedule Action Button */}
            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={handlePublishOrSchedule}
                disabled={publishingNow}
                className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold transition-colors shadow-sm disabled:opacity-50"
              >
                {publishingNow ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : scheduleEnabled ? (
                  <Clock className="w-4 h-4" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                {scheduleEnabled ? 'Schedule Meta Post' : 'Publish Now to Selected Meta Channels'}
              </button>
            </div>

            {/* Execution Results Log */}
            {publishLog.length > 0 && (
              <div className="space-y-2 pt-2">
                {publishLog.map((entry, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                      entry.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-rose-50 border-rose-200 text-rose-900'
                    }`}
                  >
                    {entry.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <span className="font-bold">{entry.channel}:</span> {entry.text}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right 5 cols: Review Quote Card Generator + Scheduled Queue */}
          <div className="lg:col-span-5 space-y-6">
            {/* HTML5 Canvas Review Quote Card Generator */}
            <div className="bg-white rounded-3xl border border-stone-200 p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-stone-900 flex items-center gap-2">
                    <ImageIcon className="w-4 h-4 text-amber-600" />
                    HTML5 Canvas Review Quote Card
                  </h3>
                  <p className="text-xs text-stone-500">
                    Turn your best 5-star review into a shareable branded image
                  </p>
                </div>
                <div className="flex gap-1.5">
                  {(['espresso', 'terracotta', 'emerald'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setQuoteTheme(t)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold capitalize border ${
                        quoteTheme === t
                          ? 'bg-stone-900 text-white border-stone-900'
                          : 'bg-stone-100 text-stone-600 border-stone-200'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex justify-center bg-stone-100 rounded-2xl p-3 border border-stone-200">
                <canvas
                  ref={canvasRef}
                  className="w-full max-w-[280px] aspect-square rounded-xl shadow-md"
                />
              </div>

              <div className="space-y-2.5">
                <textarea
                  rows={2}
                  value={quoteText}
                  onChange={(e) => setQuoteText(e.target.value)}
                  placeholder="Customer quote text..."
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 text-xs text-stone-800"
                />
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={quoteAuthor}
                    onChange={(e) => setQuoteAuthor(e.target.value)}
                    placeholder="Customer Name"
                    className="col-span-2 px-3 py-1.5 rounded-xl border border-stone-200 text-xs text-stone-800"
                  />
                  <select
                    value={quoteRating}
                    onChange={(e) => setQuoteRating(Number(e.target.value))}
                    className="px-2.5 py-1.5 rounded-xl border border-stone-200 text-xs font-bold text-stone-800"
                  >
                    {[5, 4, 3].map((r) => (
                      <option key={r} value={r}>
                        {r} ★ Stars
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="flex items-center gap-2 text-xs font-semibold text-stone-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useCanvasForFbUpload}
                    onChange={(e) => setUseCanvasForFbUpload(e.target.checked)}
                    className="rounded text-amber-600"
                  />
                  Attach Quote Card directly to Facebook post
                </label>

                <button
                  type="button"
                  onClick={handleDownloadQuoteCard}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download PNG
                </button>
              </div>
            </div>

            {/* Free Scheduler Queue */}
            <div className="bg-white rounded-3xl border border-stone-200 p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-stone-900 flex items-center gap-2">
                    <Clock className="w-4 h-4 text-amber-600" />
                    Scheduled Queue ({scheduledPosts.length})
                  </h3>
                  <p className="text-xs text-stone-500">
                    Auto-checks every 30s &amp; publishes due posts to Meta Graph API
                  </p>
                </div>
              </div>

              {scheduledPosts.length === 0 ? (
                <div className="text-center py-6 text-xs text-stone-400 border border-dashed border-stone-200 rounded-2xl">
                  No scheduled posts in queue yet.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                  {scheduledPosts.map((item) => (
                    <div
                      key={item.id}
                      className="p-3.5 rounded-2xl border border-stone-200 bg-stone-50/70 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                            item.status === 'published'
                              ? 'bg-emerald-100 text-emerald-800'
                              : item.status === 'failed'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {item.status}
                        </span>
                        <span className="text-[11px] text-stone-500 font-medium">
                          {new Date(item.scheduledForIso).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-xs text-stone-800 line-clamp-2">{item.message}</p>
                      {item.errorSummary && (
                        <p className="text-[11px] text-rose-600 font-medium">{item.errorSummary}</p>
                      )}
                      <div className="flex items-center justify-between pt-1">
                        <div className="flex gap-1.5 text-[10px] font-bold uppercase text-stone-500">
                          {item.channels.map((ch) => (
                            <span
                              key={ch}
                              className="px-2 py-0.5 rounded bg-white border border-stone-200"
                            >
                              {ch}
                            </span>
                          ))}
                        </div>
                        <div className="flex items-center gap-1.5">
                          {item.status !== 'published' && (
                            <button
                              type="button"
                              onClick={() => executeScheduledPost(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold"
                            >
                              <Play className="w-3 h-3" /> Publish Now
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteScheduledPost(item.id)}
                            className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: PAANAGAM MESSAGING WHATSAPP SENDER (WABA 1153607770460877 & PHONE ID 1538899789298059) */}
      {activeTab === 'whatsapp' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left 7 cols: Receipt Builder & Cloud API Sender */}
          <div className="lg:col-span-7 bg-white rounded-3xl border border-stone-200 p-6 shadow-sm space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg font-bold text-stone-900">
                    WhatsApp Digital Receipt Sender
                  </h2>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-mono font-bold">
                    <Lock className="w-3 h-3" /> WABA: {WHATSAPP_WABA_ID}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-mono font-bold">
                    <Lock className="w-3 h-3" /> Phone ID: {WHATSAPP_PHONE_NUMBER_ID}
                  </span>
                </div>
                <p className="text-xs text-stone-500 mt-0.5">
                  Sends instant itemised receipts directly via{' '}
                  <code className="font-mono">
                    POST https://graph.facebook.com/{WHATSAPP_GRAPH_API_VERSION}/{WHATSAPP_PHONE_NUMBER_ID}/messages
                  </code>{' '}
                  with automatic <code className="font-mono">+91</code> Indian mobile formatting
                </p>
              </div>

              <a
                href={WHATSAPP_DEV_CONSOLE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-colors"
              >
                <span>Open Meta WhatsApp Dev Console</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            {/* One-Time WhatsApp Access Token Prompt */}
            {!creds.whatsappConnected ? (
              <div className="p-4 rounded-2xl bg-amber-50/80 border border-amber-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="text-xs font-bold text-amber-950">
                    WhatsApp Access Token Setup (WABA {WHATSAPP_WABA_ID} &amp; Phone ID {WHATSAPP_PHONE_NUMBER_ID})
                  </label>
                  <a
                    href={WHATSAPP_DEV_CONSOLE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] font-bold text-emerald-800 underline"
                  >
                    Get Token from App {WHATSAPP_META_APP_ID} Console
                  </a>
                </div>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <KeyRound className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      value={inlineWaToken}
                      onChange={(e) => setInlineWaToken(e.target.value)}
                      placeholder="Paste WhatsApp Access Token once (EAAG...)"
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-amber-300 bg-white text-xs font-mono text-stone-800"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveInlineWaToken}
                    className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shrink-0"
                  >
                    Save Token
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-3.5 rounded-2xl bg-emerald-50/80 border border-emerald-200 text-emerald-950 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <span className="font-bold">Cloud API Ready:</span> Locked WABA{' '}
                  <code className="font-mono font-bold">{WHATSAPP_WABA_ID}</code> • Phone Number ID{' '}
                  <code className="font-mono font-bold">{WHATSAPP_PHONE_NUMBER_ID}</code>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('connections')}
                  className="text-emerald-800 font-bold underline"
                >
                  Manage Token
                </button>
              </div>
            )}

            {/* Customer Phone (+91 Auto-Formatting) & Guest Name */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1.5">
                  Customer Mobile Number (<code className="font-mono">+91</code> Auto-Formatted)
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="98765 43210 or +919876543210"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-stone-200 text-sm font-mono text-stone-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <p className="text-[11px] text-emerald-700 font-semibold mt-1">
                  Formatted E.164 Recipient:{' '}
                  <code className="font-mono font-bold">
                    {liveFormattedPhone.formattedDisplay || 'Enter 10-digit Indian mobile'}
                  </code>
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1.5">
                  Customer Name &amp; Receipt #
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Guest Name"
                    className="col-span-2 px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm text-stone-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  <input
                    type="text"
                    value={receiptNumber}
                    onChange={(e) => setReceiptNumber(e.target.value)}
                    placeholder="PNG-1024"
                    className="px-3 py-2.5 rounded-xl border border-stone-200 text-xs font-mono font-bold text-stone-800"
                  />
                </div>
              </div>
            </div>

            {/* Quick Paanagam Menu Item Presets */}
            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1.5">
                Quick Add Paanagam Signature Items
              </label>
              <div className="flex flex-wrap gap-1.5">
                {PAANAGAM_MENU_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => handleAddPresetItem(preset)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-stone-100 hover:bg-amber-50 hover:border-amber-300 border border-stone-200 text-xs font-semibold text-stone-700 transition-colors"
                  >
                    <Plus className="w-3 h-3 text-amber-600" />
                    <span>{preset.label}</span>
                    <span className="text-stone-400 font-mono">₹{preset.price}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Order Items & Total Amount */}
            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1.5">
                Order Items Summary
              </label>
              <textarea
                rows={3}
                value={receiptItems}
                onChange={(e) => setReceiptItems(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-xs font-mono text-stone-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1.5">
                  Total Paid Amount (₹ INR)
                </label>
                <input
                  type="text"
                  value={receiptTotalInr}
                  onChange={(e) => setReceiptTotalInr(e.target.value)}
                  placeholder="275"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm font-bold text-stone-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1.5">
                  Payment Method
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm font-semibold text-stone-800"
                >
                  <option value="UPI / GPay">UPI / GPay</option>
                  <option value="Cash">Cash</option>
                  <option value="Card">Debit / Credit Card</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1.5">
                Loyalty / Thank-You Footer Note
              </label>
              <input
                type="text"
                value={receiptCustomNote}
                onChange={(e) => setReceiptCustomNote(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-stone-200 text-xs text-stone-700"
              />
            </div>

            {receiptAlert && (
              <div
                className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                  receiptAlert.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : receiptAlert.type === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : 'bg-blue-50 border-blue-200 text-blue-900'
                }`}
              >
                {receiptAlert.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                )}
                <div className="font-medium leading-relaxed">{receiptAlert.text}</div>
              </div>
            )}

            {/* Primary Cloud API Button + Free wa.me Link Fallback */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleSendWhatsAppCloudReceipt}
                disabled={sendingReceipt}
                className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold transition-colors shadow-sm disabled:opacity-50"
              >
                {sendingReceipt ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                Send Receipt via Cloud API ({WHATSAPP_PHONE_NUMBER_ID})
              </button>

              <a
                href={liveWaMeUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleLogWaMeFallbackClick}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold transition-colors"
              >
                <MessageCircle className="w-4 h-4 text-emerald-400" />
                <span>Send Free via wa.me Link (Fallback)</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* Right 5 cols: Live WhatsApp Receipt Preview + Recent Sent Receipts */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-[#ECE5DD] rounded-3xl border border-stone-300 p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-emerald-700 text-white flex items-center justify-center font-bold text-xs">
                    P
                  </div>
                  <div>
                    <div className="text-xs font-bold text-stone-900">
                      {creds.whatsappVerifiedName || businessName}
                    </div>
                    <div className="text-[10px] text-stone-600">
                      To: {liveFormattedPhone.formattedDisplay || '+91 98765 43210'}
                    </div>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                  Live WhatsApp Preview
                </span>
              </div>

              <div className="bg-[#DCF8C6] text-stone-900 rounded-2xl p-4 shadow-xs text-xs font-sans whitespace-pre-wrap leading-relaxed border border-emerald-200">
                {liveReceiptText}
              </div>
            </div>

            {/* Sent Receipts Log */}
            <div className="bg-white rounded-3xl border border-stone-200 p-6 shadow-sm space-y-3">
              <h3 className="text-sm font-bold text-stone-900">
                Recent WhatsApp Receipts ({sentReceipts.length})
              </h3>
              {sentReceipts.length === 0 ? (
                <p className="text-xs text-stone-400 py-4 text-center border border-dashed border-stone-200 rounded-2xl">
                  No receipts sent in this session yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {sentReceipts.map((r) => (
                    <div
                      key={r.id}
                      className="p-3 rounded-2xl border border-stone-200 bg-stone-50 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-bold text-stone-900">
                          {r.customerName} • +{r.formattedPhone}
                        </div>
                        <div className="text-[11px] text-stone-500">
                          #{r.receiptNumber} • ₹{r.totalAmountInr} ({r.paymentMethod})
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                          r.sentVia === 'cloud_api'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-stone-200 text-stone-700'
                        }`}
                      >
                        {r.sentVia === 'cloud_api' ? 'Cloud API' : 'wa.me'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: FB & IG REVIEWS & CLIENT-SIDE AI SENTIMENT ANALYSIS */}
      {activeTab === 'reviews' && (
        <div className="space-y-6">
          {/* Action Control Bar */}
          <div className="bg-white rounded-3xl border border-stone-200 p-5 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-stone-900">
                Facebook &amp; Instagram Comment / Review Intelligence
              </h2>
              <p className="text-xs text-stone-500">
                Fetch live Facebook Page ratings/comments &amp; Instagram post comments directly via
                Graph API, run English/Tamil/Tanglish sentiment analysis, and publish replies in 1
                click
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleFetchAllReviews}
                disabled={fetchingReviews}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold transition-colors disabled:opacity-50"
              >
                {fetchingReviews ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
                Fetch FB &amp; IG Feedback
              </button>

              <button
                type="button"
                onClick={handleRunAiAnalysis}
                disabled={runningAiAnalysis || reviews.length === 0}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors shadow-sm disabled:opacity-50"
              >
                {runningAiAnalysis ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                Run AI Sentiment Analysis
              </button>
            </div>
          </div>

          {/* Fetch Status Notices */}
          {platformNotice.length > 0 && (
            <div className="bg-stone-100 border border-stone-200 rounded-2xl p-3.5 flex flex-wrap gap-2">
              {platformNotice.map((msg, i) => (
                <span
                  key={i}
                  className="px-2.5 py-1 rounded-lg bg-white border border-stone-200 text-xs text-stone-700 font-medium"
                >
                  {msg}
                </span>
              ))}
            </div>
          )}

          {reviewsError && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span className="font-medium">{reviewsError}</span>
            </div>
          )}

          {/* AI SENTIMENT ANALYSIS DASHBOARD */}
          {aiAnalysis && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Sentiment Breakdown Card */}
              <div className="lg:col-span-4 bg-white rounded-3xl border border-stone-200 p-6 shadow-sm space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
                    Sentiment Breakdown
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 text-xs font-bold">
                    {aiAnalysis.totalAnalyzed} Analyzed
                  </span>
                </div>

                <div className="flex items-baseline gap-3">
                  <span className="text-4xl font-extrabold text-stone-900">
                    {Number(aiAnalysis.overallRating || 0).toFixed(1)}
                  </span>
                  <div className="flex text-amber-500">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        className={`w-4 h-4 ${
                          s <= Math.round(aiAnalysis.overallRating || 5)
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-stone-300'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5 pt-2">
                  <div>
                    <div className="flex justify-between text-xs font-bold text-emerald-700 mb-1">
                      <span>Positive</span>
                      <span>{aiAnalysis.positivePct}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-stone-100 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full"
                        style={{ width: `${aiAnalysis.positivePct}%` }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs font-bold text-amber-700 mb-1">
                      <span>Neutral</span>
                      <span>{aiAnalysis.neutralPct}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-stone-100 overflow-hidden">
                      <div
                        className="h-full bg-amber-400 rounded-full"
                        style={{ width: `${aiAnalysis.neutralPct}%` }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs font-bold text-rose-700 mb-1">
                      <span>Negative</span>
                      <span>{aiAnalysis.negativePct}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-stone-100 overflow-hidden">
                      <div
                        className="h-full bg-rose-500 rounded-full"
                        style={{ width: `${aiAnalysis.negativePct}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Top Praise & Pain Points */}
              <div className="lg:col-span-4 bg-white rounded-3xl border border-stone-200 p-6 shadow-sm space-y-4">
                <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
                  Top Praise &amp; Pain Points
                </span>

                <div className="space-y-2">
                  <div className="text-xs font-bold text-emerald-800 flex items-center gap-1.5">
                    <ThumbsUp className="w-3.5 h-3.5 text-emerald-600" />
                    What Guests Love
                  </div>
                  <ul className="space-y-1.5">
                    {(aiAnalysis.topPraise || []).map((item, idx) => (
                      <li
                        key={idx}
                        className="text-xs text-stone-700 bg-emerald-50/70 border border-emerald-200/70 px-3 py-1.5 rounded-xl"
                      >
                        • {item}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-2 pt-1">
                  <div className="text-xs font-bold text-rose-800 flex items-center gap-1.5">
                    <ThumbsDown className="w-3.5 h-3.5 text-rose-600" />
                    Recurring Pain Points
                  </div>
                  <ul className="space-y-1.5">
                    {(aiAnalysis.topPainPoints || []).map((item, idx) => (
                      <li
                        key={idx}
                        className="text-xs text-stone-700 bg-rose-50/70 border border-rose-200/70 px-3 py-1.5 rounded-xl"
                      >
                        • {item}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* 3 Actionable Improvements */}
              <div className="lg:col-span-4 bg-white rounded-3xl border border-stone-200 p-6 shadow-sm space-y-4">
                <span className="text-xs font-bold uppercase tracking-wider text-stone-400 flex items-center gap-1.5">
                  <Lightbulb className="w-4 h-4 text-amber-500" />
                  3 Actionable Improvements
                </span>

                <div className="space-y-2.5">
                  {(aiAnalysis.actionableImprovements || []).slice(0, 3).map((step, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200/80 flex items-start gap-2.5"
                    >
                      <span className="w-5 h-5 rounded-lg bg-amber-600 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <p className="text-xs text-stone-800 font-medium leading-relaxed">{step}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Filter Pills (Meta ONLY: ALL, facebook, instagram) */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {(['ALL', 'facebook', 'instagram'] as const).map((plat) => (
                <button
                  key={plat}
                  type="button"
                  onClick={() => setReviewPlatformFilter(plat)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold uppercase transition-all ${
                    reviewPlatformFilter === plat
                      ? 'bg-stone-900 text-white'
                      : 'bg-white border border-stone-200 text-stone-600 hover:bg-stone-50'
                  }`}
                >
                  {plat === 'ALL' ? `All Meta Channels (${reviews.length})` : plat}
                </button>
              ))}
            </div>
          </div>

          {/* Reviews & Comments List */}
          {filteredReviews.length === 0 ? (
            <div className="bg-white rounded-3xl border border-stone-200 p-12 text-center space-y-3">
              <MessageSquare className="w-8 h-8 text-stone-400 mx-auto" />
              <div className="text-sm font-bold text-stone-800">
                No Facebook or Instagram feedback loaded yet
              </div>
              <p className="text-xs text-stone-500 max-w-md mx-auto">
                Click <strong>Fetch FB &amp; IG Feedback</strong> above to pull real-time ratings
                and comments directly from your connected Facebook Page and Instagram Business
                account.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredReviews.map((rev) => (
                <div
                  key={rev.id}
                  className="bg-white rounded-3xl border border-stone-200 p-5 shadow-sm flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                              rev.platform === 'facebook'
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-pink-100 text-pink-800'
                            }`}
                          >
                            {rev.platform} • {rev.kind.replace('_', ' ')}
                          </span>
                          <span className="text-xs font-bold text-stone-900">{rev.author}</span>
                        </div>
                        <div className="text-[11px] text-stone-400 mt-0.5">
                          {new Date(rev.createdAt).toLocaleString()}
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 text-amber-500">
                        {[1, 2, 3, 4, 5].map((s) => (
                          <Star
                            key={s}
                            className={`w-3.5 h-3.5 ${
                              s <= (rev.rating || 5)
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-stone-200'
                            }`}
                          />
                        ))}
                      </div>
                    </div>

                    <p className="text-xs text-stone-800 leading-relaxed">{rev.text}</p>

                    {rev.existingReply && (
                      <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-950">
                        <span className="font-bold">Published Reply:</span> {rev.existingReply}
                      </div>
                    )}
                  </div>

                  {/* One-Click AI Reply & Direct Publish Controls */}
                  <div className="space-y-2.5 pt-3 border-t border-stone-100">
                    <textarea
                      rows={2}
                      value={replyDrafts[rev.id] ?? ''}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [rev.id]: e.target.value }))
                      }
                      placeholder="Click 'Generate Reply' or type your response..."
                      className="w-full px-3 py-2 rounded-xl border border-stone-200 text-xs text-stone-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleGenerateAiReply(rev)}
                          disabled={generatingReplyFor === rev.id}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-bold transition-colors disabled:opacity-50"
                        >
                          {generatingReplyFor === rev.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                          )}
                          Generate Reply
                        </button>

                        <button
                          type="button"
                          onClick={() => handleLoadReviewIntoQuoteCard(rev)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-stone-200 hover:bg-amber-50 text-stone-700 text-xs font-semibold"
                          title="Turn this review into a social Quote Card"
                        >
                          <Quote className="w-3 h-3 text-amber-600" />
                          Quote Card
                        </button>
                      </div>

                      {rev.canReplyViaApi && (
                        <button
                          type="button"
                          onClick={() => handlePostReplyDirect(rev)}
                          disabled={postingReplyFor === rev.id}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors disabled:opacity-50"
                        >
                          {postingReplyFor === rev.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          Post Reply
                        </button>
                      )}
                    </div>

                    {replyStatusMsg[rev.id] && (
                      <div
                        className={`text-[11px] font-medium px-2.5 py-1.5 rounded-lg ${
                          replyStatusMsg[rev.id].ok
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-rose-50 text-rose-800'
                        }`}
                      >
                        {replyStatusMsg[rev.id].text}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

function theScheduledUnixIsNativeEligible(scheduledMs: number): boolean {
  const diffSec = Math.floor((scheduledMs - Date.now()) / 1000);
  // Meta Graph API requires scheduled_publish_time between 10 minutes (600s) and 75 days (6480000s)
  return diffSec >= 600 && diffSec <= 6480000;
}

export const MetaGmbGrowthSuiteView = MetaGmbGrowthSuiteModule;
export default MetaGmbGrowthSuiteModule;
