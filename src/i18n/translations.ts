export type InterfaceLanguage = 'en' | 'ta';

export const TRANSLATIONS: Record<
  InterfaceLanguage,
  {
    appTitle: string;
    subtitle: string;
    phaseBadge: string;
    devPreviewNotice: string;
    systemStatus: string;
    apiHealth: string;
    apiReadiness: string;
    moduleBoundaries: string;
    scaffoldedLabel: string;
    businessProfile: string;
    locationLabel: string;
    hoursLabel: string;
    openingLabel: string;
    accessLabel: string;
  }
> = {
  en: {
    appTitle: 'Paanagam Intelligence',
    subtitle: 'Paanagam Café • Valayapatty, Namakkal',
    phaseBadge: 'Phase 01 Foundation Preview',
    devPreviewNotice:
      'Development-only foundation preview. No business data or privileged functionality is exposed.',
    systemStatus: 'System Status',
    apiHealth: 'API Health',
    apiReadiness: 'API Readiness',
    moduleBoundaries: 'Approved Module Boundaries (15)',
    scaffoldedLabel: 'Scaffolded',
    businessProfile: 'Business Configuration',
    locationLabel: 'Location',
    hoursLabel: 'Operating Hours',
    openingLabel: 'Opening Date',
    accessLabel: 'Access Model',
  },
  ta: {
    appTitle: 'பானகம் நுண்ணறிவு',
    subtitle: 'பானகம் கஃபே • வளையப்பட்டி, நாமக்கல்',
    phaseBadge: 'கட்டம் 01 அடித்தள முன்னோட்டம்',
    devPreviewNotice:
      'உருவாக்கத்திற்கான அடித்தள முன்னோட்டம் மட்டுமே. வணிகத் தரவு எதுவும் காட்டப்படவில்லை.',
    systemStatus: 'அமைப்பு நிலை',
    apiHealth: 'API நலன்',
    apiReadiness: 'API தயார்நிலை',
    moduleBoundaries: 'அங்கீகரிக்கப்பட்ட தொகுதி எல்லைகள் (15)',
    scaffoldedLabel: 'அடித்தளம் அமைக்கப்பட்டது',
    businessProfile: 'வணிக அமைப்பு',
    locationLabel: 'இடம்',
    hoursLabel: 'செயல்பாட்டு நேரம்',
    openingLabel: 'திறப்பு தேதி',
    accessLabel: 'அணுகல் முறை',
  },
};
