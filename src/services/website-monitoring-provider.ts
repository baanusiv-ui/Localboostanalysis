import {parsePageSpeed,publicAuditUrl} from '../config/pageSpeedEvidence.ts';
import type {MonitorProvider} from './website-monitoring-worker.ts';
import type {MonitorScope} from './website-monitoring-store.ts';
export function createPageSpeedMonitorProvider(config:{scope:MonitorScope;url:string},request:typeof fetch=fetch):MonitorProvider{
 const target=publicAuditUrl(config.url);
 const scope={...config.scope};
 return {supportedJobs:['performance'],async measure(actual,job,signal){
 if(actual.organizationId!==scope.organizationId||actual.outletId!==scope.outletId||actual.websiteId!==scope.websiteId)throw new Error('Monitoring scope mismatch');
 if(job!=='performance')throw new Error('Monitoring provider not configured for this job');
 const scores:number[]=[];
 const measurements:ReturnType<typeof parsePageSpeed>[]=[];
 for(const strategy of ['mobile','desktop'] as const){
 const query=new URLSearchParams({url:target,strategy,category:'performance'});
 const response=await request('https://www.googleapis.com/pagespeedonline/v5/runPagespeed?'+query,{signal,redirect:'error',credentials:'omit'});
 if(!response.ok)throw new Error('PageSpeed request failed: '+response.status);
 const measurement=parsePageSpeed(await response.json(),strategy);
 if(measurement.url!==target||measurement.score===null)throw new Error('Missing or mismatched performance evidence');
 scores.push(measurement.score);
 measurements.push(measurement);
 }
 return {score:Math.min(...scores),available:null,measurements};
 }};
}
