export interface PageSpeedMeasurement {strategy:'mobile'|'desktop';score:number|null;observedAt:string;url:string}
export function publicAuditUrl(input:string):string{
 const u=new URL(input.trim());
 if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.port||!u.hostname.includes('.')||/^(?:\d|\[)/.test(u.hostname)||/\.(?:local|internal|localhost|test|invalid)$/i.test(u.hostname))throw new Error('Public HTTPS URL required');
 return u.href;
}
export function parsePageSpeed(raw:unknown,strategy:PageSpeedMeasurement['strategy']):PageSpeedMeasurement{
 const r=(raw as {lighthouseResult?:{finalDisplayedUrl?:string;finalUrl?:string;fetchTime?:string;categories?:{performance?:{score?:number|null}}}})?.lighthouseResult;
 const url=r?.finalDisplayedUrl??r?.finalUrl;
 const observedAt=r?.fetchTime;
 if(!url||!observedAt||!Number.isFinite(Date.parse(observedAt)))throw new Error('Missing PageSpeed measurement provenance');
 const score=r?.categories?.performance?.score;
 return {strategy,url:publicAuditUrl(url),observedAt,score:typeof score==='number'&&Number.isFinite(score)&&score>=0&&score<=1?Math.round(score*100):null};
}
