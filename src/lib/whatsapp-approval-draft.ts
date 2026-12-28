import type {WhatsappAiSuggestion} from './whatsapp.ts';
import {classifyWhatsappMessageHeuristics} from './whatsapp-intent.ts';

export function buildPbosApprovalDraft(body: string, messageType: string): WhatsappAiSuggestion {
  const classification = classifyWhatsappMessageHeuristics(body);
  const escalateToHuman = classification.escalateToHuman || messageType !== 'text';
  return {
    ...classification, escalateToHuman,
    escalationReason: escalateToHuman ? classification.escalationReason || 'Media or non-text enquiry requires review.' : null,
    replyTamil: escalateToHuman
      ? 'வணக்கம். உங்கள் செய்திக்கு நன்றி. உங்கள் கோரிக்கையை எங்கள் குழு சரிபார்க்க வேண்டும்.'
      : 'வணக்கம்! உங்கள் செய்திக்கு நன்றி. உங்கள் கேள்விக்கான விவரங்களைச் சரிபார்த்துப் பதிலளிக்கிறோம்.',
    replyEnglish: escalateToHuman
      ? 'Thank you for your message. Your request needs review by our team.'
      : 'Thank you for contacting us. We will check the details of your enquiry before replying.',
    source: 'deterministic_fallback', approvalStatus: 'pending_approval',
    generatedAt: new Date().toISOString(), approvedAt: null,
  };
}

export type CandidateReplyReview =
 | {state:'consent_review';intent:'opt_out';requiresHuman:true}
 | {state:'human_review';intent:string;requiresHuman:true}
 | {state:'draft_only';intent:string;requiresHuman:true;replyTamil:string;replyEnglish:string};

// Read-only suggestion based on actual signed inbound text; never marks consent
// as granted, claims a current service window, confirms orders or performs a send.
export function candidateReplyReview(body:string,type:string):CandidateReplyReview{
 if(type!=='text'||!body.trim())return {state:'human_review',intent:'non_text',requiresHuman:true};
 if(/(?:^|\b)(?:stop|unsubscribe|opt[ -]?out|do not (?:message|contact|send))(?:\b|$)|நிறுத்து|வேண்டாம்|செய்தி அனுப்பாத|बंद करो|मत भेजो/i.test(body))
  return {state:'consent_review',intent:'opt_out',requiresHuman:true};
 const draft=buildPbosApprovalDraft(body,type);
 if(draft.escalateToHuman||['order','reservation'].includes(draft.intent))
  return {state:'human_review',intent:draft.intent,requiresHuman:true};
 return {state:'draft_only',intent:draft.intent,requiresHuman:true,replyTamil:draft.replyTamil,replyEnglish:draft.replyEnglish};
}
