export const TECHNICAL_AUDIT_CHECKS = [
{id:'performance',title:'Mobile and desktop performance',evidence:'PageSpeed Insights or Lighthouse report with URL and date',action:'Measure both device categories and address reported bottlenecks.'},
{id:'vitals',title:'Core Web Vitals',evidence:'Field LCP, INP and CLS; label lab results separately',action:'Improve slow rendering, interaction delays and layout shifts.'},
{id:'indexing',title:'Search indexing',evidence:'Authorized Search Console URL inspection',action:'Resolve confirmed indexing exclusions and canonical conflicts.'},
{id:'metadata',title:'Page metadata',evidence:'Public HTML title, description and canonical URL',action:'Add unique relevant titles and descriptions and correct canonicals.'},
{id:'schema',title:'Structured data',evidence:'Public JSON-LD and validation report',action:'Validate accurate Restaurant or LocalBusiness details.'},
{id:'crawl',title:'Crawlability',evidence:'Public robots.txt, sitemap and HTTP response evidence',action:'Resolve unintended crawl blocks and invalid sitemap URLs.'},
{id:'languages',title:'Tamil and English SEO',evidence:'Public language attributes and alternate URLs where applicable',action:'Set accurate language metadata and reciprocal hreflang for separate localized URLs.'},
{id:'images',title:'Image SEO',evidence:'Public image markup, dimensions, alt text and transfer sizes',action:'Provide meaningful alt text for informative images and optimize delivery.'}
] as const;

export type TechnicalCheckId = typeof TECHNICAL_AUDIT_CHECKS[number]['id'];
export interface TechnicalAuditEvidence {
 check: TechnicalCheckId;
 source: string;
 observedAt: string;
 url: string;
 passed: boolean;
}
export function summarizeTechnicalAudit(evidence: readonly TechnicalAuditEvidence[]) {
 const checks=TECHNICAL_AUDIT_CHECKS.map(check=>{
 const valid=evidence.filter(e=>e.check===check.id && typeof e.passed==='boolean' && typeof e.source==='string' && e.source.trim() && Number.isFinite(Date.parse(e.observedAt)) && /^https:\/\//i.test(e.url));
 const latest=valid.reduce<TechnicalAuditEvidence|undefined>((best,e)=>!best||Date.parse(e.observedAt)>Date.parse(best.observedAt)?e:best,undefined);
 return {...check, result:latest??null};
 });
 const measured=checks.filter(c=>c.result!==null).length;
 const passed=checks.filter(c=>c.result?.passed===true).length;
 return {checks,measured,total:checks.length,passed,score:measured===checks.length?Math.round(passed/measured*100):null};
}
