export const TECHNICAL_CHECKS=['HTTPS','Indexability','Canonical URL','Page title','Meta description','Structured data','Mobile usability','Core Web Vitals','Sitemap','Robots.txt'] as const;
export type TechnicalCheck=typeof TECHNICAL_CHECKS[number];
export type AuditObservation={check:TechnicalCheck;status:'pass'|'fail'|'unknown';source:string;observedAt:string};
export function summarizeTechnicalAudit(observations:readonly AuditObservation[]){
 const valid=new Map<TechnicalCheck,AuditObservation>();
 for(const o of observations){
 if(!TECHNICAL_CHECKS.includes(o.check)||!['pass','fail','unknown'].includes(o.status)||!o.source.trim()||!Number.isFinite(Date.parse(o.observedAt)))throw new Error('Invalid audit observation');
 if(valid.has(o.check))throw new Error('Duplicate audit check');
 valid.set(o.check,o);
 }
 const checks=TECHNICAL_CHECKS.map(check=>({check,status:valid.get(check)?.status??'unknown',source:valid.get(check)?.source??null,observedAt:valid.get(check)?.observedAt??null}));
 const measured=checks.filter(c=>c.status!=='unknown').length;
 const passed=checks.filter(c=>c.status==='pass').length;
 return {checks,measured,total:checks.length,score:measured?Math.round(100*passed/measured):null};
}
