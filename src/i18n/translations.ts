export type InterfaceLanguage = 'en' | 'ta';

export type DateRangePreset = 'today' | '7d' | '30d' | 'month';

export const DATE_RANGE_LABELS: Record<InterfaceLanguage, Record<DateRangePreset, string>> = {
  en: {
    today: 'Today',
    '7d': 'Last 7 Days',
    '30d': 'Last 30 Days',
    month: 'This Month',
  },
  ta: {
    today: 'இன்று',
    '7d': 'கடந்த 7 நாட்கள்',
    '30d': 'கடந்த 30 நாட்கள்',
    month: 'இந்த மாதம்',
  },
};

export const MODULE_NAMES_TA: Record<string, string> = {
  'executive-dashboard': 'நிர்வாக முகப்பு',
  'sales-intelligence': 'விற்பனை நுண்ணறிவு',
  'finance-intelligence': 'நிதி நுண்ணறிவு',
  'inventory-intelligence': 'சரக்கு நுண்ணறிவு',
  'recipe-sop-intelligence': 'செய்முறை நுண்ணறிவு',
  'staff-operations': 'பணியாளர் & செயல்பாடு',
  'customer-intelligence': 'வாடிக்கையாளர் நுண்ணறிவு',
  'marketing-intelligence': 'சந்தைப்படுத்தல் நுண்ணறிவு',
  'digital-growth-intelligence': 'டிஜிட்டல் வளர்ச்சி',
  'whatsapp-crm': 'WhatsApp & CRM',
  'competitor-intelligence': 'போட்டியாளர் நுண்ணறிவு',
  'ai-business-advisor': 'AI வணிக ஆலோசகர்',
  'automation-centre': 'தானியங்கி மையம்',
  'reports-alerts': 'அறிக்கைகள் & எச்சரிக்கைகள்',
  'settings-connections': 'அமைப்புகள் & இணைப்புகள்',
};

export const TRANSLATIONS: Record<
  InterfaceLanguage,
  {
    appTitle: string;
    subtitle: string;
    ownerOnlyBadge: string;
    systemStatus: string;
    apiHealth: string;
    apiReadiness: string;
    disconnectedNotice: string;
    noDataYet: string;
    awaitingPipeline: string;
    loadingText: string;
    collapseSidebar: string;
    expandSidebar: string;
  }
> = {
  en: {
    appTitle: 'Paanagam Intelligence',
    subtitle: 'Paanagam Café • Valayapatty, Namakkal',
    ownerOnlyBadge: 'Owner Only',
    systemStatus: 'System & Integration Status',
    apiHealth: 'API Health',
    apiReadiness: 'API Readiness',
    disconnectedNotice:
      'Live business data is not connected yet. All metrics reflect genuine integration status with zero fabricated analytics.',
    noDataYet: 'No live data connected',
    awaitingPipeline: 'Awaiting authorized data pipeline in upcoming phases.',
    loadingText: 'Checking system status...',
    collapseSidebar: 'Collapse sidebar',
    expandSidebar: 'Expand sidebar',
  },
  ta: {
    appTitle: 'பானகம் நுண்ணறிவு',
    subtitle: 'பானகம் கஃபே • வளையப்பட்டி, நாமக்கல்',
    ownerOnlyBadge: 'உரிமையாளர் மட்டும்',
    systemStatus: 'அமைப்பு & இணைப்பு நிலை',
    apiHealth: 'API நலன்',
    apiReadiness: 'API தயார்நிலை',
    disconnectedNotice:
      'நேரடி வணிகத் தரவு இன்னும் இணைக்கப்படவில்லை. அனைத்து அளவீடுகளும் உண்மையான இணைப்பு நிலையை மட்டுமே காட்டுகின்றன.',
    noDataYet: 'நேரடி தரவு இணைக்கப்படவில்லை',
    awaitingPipeline: 'அடுத்த கட்டங்களில் அங்கீகரிக்கப்பட்ட தரவு இணைப்பு வரும்.',
    loadingText: 'அமைப்பு நிலையைச் சரிபார்க்கிறது...',
    collapseSidebar: 'பக்கப்பட்டியைச் சுருக்கு',
    expandSidebar: 'பக்கப்பட்டியை விரி',
  },
};
