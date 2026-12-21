import { EXEC_TARGETS, type NavTarget } from './executiveDashboard.ts';

/** Sections available in the Supabase candidate (kept in sync with src/services/section-names.mjs by test). */
export const CANDIDATE_SECTIONS = [
  'Executive Dashboard', 'Business Intelligence', 'Food Costing & Menu Engineering', 'Sales Intelligence', 'Competitor Intelligence', 'AI Advisor', 'Reports & Alerts',
  'Growth Overview', 'Search Intelligence', 'Local Intelligence', 'Social & Content Intelligence', 'Conversion Intelligence',
  'Reputation & Sentiment', 'Website Management', 'Customers & Loyalty', 'Automation Centre',
  'CCTV & SmartConnect', 'Equipment Intelligence', 'Staff & Housekeeping', 'Compliance & Inspections', 'Settings & Connections',
] as const;

const BY_TARGET: Record<string, (typeof CANDIDATE_SECTIONS)[number]> = {
  [key(EXEC_TARGETS.salesAnalytics)]: 'Sales Intelligence',
  [key(EXEC_TARGETS.gbp)]: 'Local Intelligence',
  [key(EXEC_TARGETS.reviews)]: 'Reputation & Sentiment',
  [key(EXEC_TARGETS.social)]: 'Social & Content Intelligence',
  [key(EXEC_TARGETS.metaSetup)]: 'Settings & Connections',
  [key(EXEC_TARGETS.whatsappSetup)]: 'Settings & Connections',
  [key(EXEC_TARGETS.briefing)]: 'AI Advisor',
  [key(EXEC_TARGETS.posConnection)]: 'Settings & Connections',
  [key(EXEC_TARGETS.diagnostics)]: 'Settings & Connections',
  [key(EXEC_TARGETS.alerts)]: 'Reports & Alerts',
  [key(EXEC_TARGETS.reports)]: 'Reports & Alerts',
};
function key(t: NavTarget): string { return `${t.section}:${t.subTab ?? ''}`; }

/** Candidate section for a dashboard drill-down target, or null when the candidate has no such destination. */
export function candidateSectionFor(section: string, subTab?: string): (typeof CANDIDATE_SECTIONS)[number] | null {
  return BY_TARGET[`${section}:${subTab ?? ''}`] ?? null;
}
