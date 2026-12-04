export const APPROVED_GROWTH_DISCIPLINES = [
  { code: 'SEO', name: 'Search Engine Optimization', tab: 'Search Intelligence' },
  { code: 'GEO', name: 'Generative Engine Optimization', tab: 'AI Visibility' },
  { code: 'AEO', name: 'Answer Engine Optimization', tab: 'AI Visibility' },
  { code: 'LSEO', name: 'Local SEO', tab: 'Local Intelligence' },
  { code: 'VSO', name: 'Voice Search Optimization', tab: 'Voice Search' },
  { code: 'SXO', name: 'Search Experience Optimization', tab: 'Conversion Intelligence' },
  { code: 'CRO', name: 'Conversion Rate Optimization', tab: 'Conversion Intelligence' },
  { code: 'SMO', name: 'Social Media Optimization', tab: 'Social & Content Intelligence' },
  { code: 'SSO', name: 'Social Search Optimization', tab: 'Social & Content Intelligence' },
  { code: 'VIDEO_SEO', name: 'Video SEO', tab: 'Social & Content Intelligence' },
  { code: 'ORM', name: 'Online Reputation Management', tab: 'Reputation & Sentiment' },
  { code: 'LLMO', name: 'Large Language Model Optimization', tab: 'AI Visibility' },
  { code: 'TECHNICAL_SEO', name: 'Technical SEO', tab: 'Technical Audit' },
  { code: 'MULTILINGUAL_SEO', name: 'Multilingual SEO (TA/EN/HI)', tab: 'Search Intelligence' },
  { code: 'IMAGE_SEO', name: 'Image SEO', tab: 'Technical Audit' },
  { code: 'ENTITY_SEO', name: 'Entity SEO', tab: 'AI Visibility' },
  { code: 'HYPERLOCAL_SEO', name: 'Hyperlocal SEO (Valayapatty / Namakkal)', tab: 'Local Intelligence' },
  { code: 'UXO', name: 'User Experience Optimization', tab: 'Conversion Intelligence' },
  { code: 'RETENTION_OPT', name: 'Customer Retention Optimization', tab: 'Customer Retention' },
] as const;

export type GrowthDisciplineCode = (typeof APPROVED_GROWTH_DISCIPLINES)[number]['code'];

export interface DisciplineReport {
  code: GrowthDisciplineCode;
  name: string;
  tab: string;
  status: 'connected' | 'disconnected' | 'insufficient_data';
  score: number | null;
  previousPeriodDelta: number | null;
  sourceAttribution: string;
  issues: string[];
  recommendations: string[];
  checklist: string[];
  lastSyncedAt: string | null;
  dataCompletenessPercent: number;
}

export function calculateCompositeGrowthScore(
  scores: ReadonlyArray<number | null>,
): number | null {
  const valid = scores.filter((s): s is number => s !== null && Number.isFinite(s));
  if (valid.length === 0) return null;
  const sum = valid.reduce((acc, v) => acc + v, 0);
  return Math.round((sum / valid.length) * 100) / 100;
}
