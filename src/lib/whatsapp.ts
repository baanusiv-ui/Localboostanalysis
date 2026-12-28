export type WhatsappMessageStatus =
  | 'received'
  | 'sent'
  | 'sandbox_queued'
  | 'delivered'
  | 'read'
  | 'failed';
export type WhatsappIntentType =
  | 'complaint'
  | 'enquiry'
  | 'order'
  | 'feedback'
  | 'menu_enquiry'
  | 'reservation'
  | 'general';
export interface WhatsappAiSuggestion {
  intent: WhatsappIntentType;
  sentiment: 'positive' | 'neutral' | 'negative';
  urgency: 'low' | 'medium' | 'high';
  escalateToHuman: boolean;
  escalationReason?: string | null;
  replyTamil: string;
  replyEnglish: string;
  provider?: string;
  model?: string;
  source: 'ai_provider' | 'deterministic_fallback';
  approvalStatus: 'pending_approval' | 'approved_sent' | 'dismissed' | 'auto_sent';
  generatedAt: string;
  approvedAt?: string | null;
}
