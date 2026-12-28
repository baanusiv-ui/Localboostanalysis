import type {WhatsappIntentType} from './whatsapp.ts';

export function classifyWhatsappMessageHeuristics(body: string): {
  intent: WhatsappIntentType;
  sentiment: 'positive' | 'neutral' | 'negative';
  urgency: 'low' | 'medium' | 'high';
  escalateToHuman: boolean;
  escalationReason: string | null;
} {
  const text = String(body || '').toLowerCase();

  const complaintPatterns =
    /(complain|support|help|assist|issue|problem|worst|bad|cold food|stale|rude|refund|cancel|spoiled|hair|dirty|wrong order|missing item|overcharg|disgust|horrible|unacceptable|terrible|late delivery|delayed|cheat|mosam|kevalam|sari illa|pugar|உதவி|புகார்|பிரச்சனை|தாமதம்|மோசம்)/i;
  const reservationPatterns =
    /(book|table|reserv|seat|guests|tonight|dinner|lunch|family of|party of|slot|timing|முன்பதிவு|மேசை|டேபிள்)/i;
  const menuPatterns =
    /(menu|price|rate|special|biryani|dosa|mutton|chicken|veg|non-veg|payasam|paanagam|dish|available|cost|today'?s|vilai|saapadu|மெனு|விலை|சிறப்பு)/i;
  const orderPatterns =
    /(order|takeaway|parcel|delivery|pack|swiggy|zomato|pickup|ready|eta|status|bill|invoice|ஆர்டர்|பார்சல்)/i;
  const feedbackPatterns =
    /(feedback|review|delicious|amazing|tasty|loved|superb|awesome|good food|thank you|thanks|nandri|super|arumai|nalla|நன்றி|சுவை|அருமை)/i;
  const enquiryPatterns =
    /(open|close|hours|timing|address|location|where|parking|catering|event|party|bulk|hall|contact|phone|enquir|inquir|info|நேரம்|முகவரி)/i;

  if (complaintPatterns.test(text)) {
    return {
      intent: 'complaint',
      sentiment: 'negative',
      urgency: 'high',
      escalateToHuman: true,
      escalationReason: 'Customer complaint or service issue detected — requires human operator review.',
    };
  }
  if (reservationPatterns.test(text)) {
    return {
      intent: 'reservation',
      sentiment: 'neutral',
      urgency: 'medium',
      escalateToHuman: false,
      escalationReason: null,
    };
  }
  if (orderPatterns.test(text)) {
    return {
      intent: 'order',
      sentiment: 'neutral',
      urgency: 'medium',
      escalateToHuman: false,
      escalationReason: null,
    };
  }
  if (menuPatterns.test(text)) {
    return {
      intent: 'menu_enquiry',
      sentiment: 'neutral',
      urgency: 'low',
      escalateToHuman: false,
      escalationReason: null,
    };
  }
  if (feedbackPatterns.test(text)) {
    return {
      intent: 'feedback',
      sentiment: 'positive',
      urgency: 'low',
      escalateToHuman: false,
      escalationReason: null,
    };
  }
  if (enquiryPatterns.test(text)) {
    return {
      intent: 'enquiry',
      sentiment: 'neutral',
      urgency: 'low',
      escalateToHuman: false,
      escalationReason: null,
    };
  }
  return {
    intent: 'general',
    sentiment: 'neutral',
    urgency: 'low',
    escalateToHuman: false,
    escalationReason: null,
  };
}

