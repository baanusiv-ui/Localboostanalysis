/** Evidence catalog only; no synthetic rankings or performance values. */
export const GROWTH_DISCIPLINES = [
['SEO','search'],['GEO','ai'],['AEO','ai'],['LSEO','local'],['VSO','voice'],['SXO','conversion'],['CRO','conversion'],['SMO','social'],['SSO','social'],['Video SEO','social'],['ORM','reputation'],['LLMO','ai'],['Technical SEO','technical'],['Multilingual SEO','search'],['Image SEO','technical'],['Entity SEO','search'],['Hyperlocal SEO','local'],['UXO','conversion'],['Customer Retention Optimization','retention']
] as const;
export type GrowthDiscipline = typeof GROWTH_DISCIPLINES[number][0];
export interface GrowthEvidence { source: string; observedAt: string; passed: boolean; weight: number }
export function growthReadiness(evidence: readonly GrowthEvidence[]): number | null {
  if (!evidence.length) return null;
  let total=0, passed=0;
  for(const item of evidence){
    if(!item.source.trim() || !Number.isFinite(Date.parse(item.observedAt)) || !Number.isFinite(item.weight) || item.weight<=0 || typeof item.passed!=='boolean') throw new Error('Invalid growth evidence');
    total+=item.weight;
    if(item.passed) passed+=item.weight;
  }
  if(!Number.isFinite(total)) throw new Error('Invalid total weight');
  return Math.round(passed/total*100);
}
