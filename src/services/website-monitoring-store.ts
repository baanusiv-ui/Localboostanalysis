import {createHash,randomUUID} from 'node:crypto';
import type {PbosPersistenceAdapter} from './pbos-firestore-store.ts';
import type {WebsiteMonitorJob} from '../config/websiteMonitoringSchedule.ts';
export const MONITOR_COLLECTION='pbosWebsiteMonitorRuns';
export interface MonitorScope {organizationId:string;outletId:string;websiteId:string}
export type MonitorResult={score:number|null;available:boolean|null;measurements?:import('../config/pageSpeedEvidence.ts').PageSpeedMeasurement[]};
type Run={scope:MonitorScope;key:string;job:WebsiteMonitorJob;status:'running'|'completed'|'failed';token:string;attempt:number;leaseUntil:number;updatedAt:number;result?:MonitorResult};
function id(scope:MonitorScope,key:string){
 if(![scope.organizationId,scope.outletId,scope.websiteId].every(v=>typeof v==='string'&&v.trim())||!/^\d{4}-\d{2}-\d{2}:(availability|performance|summary)$/.test(key))throw new Error('Invalid monitor scope or key');
 return createHash('sha256').update(JSON.stringify([scope.organizationId,scope.outletId,scope.websiteId,key])).digest('hex');
}
export async function claimMonitorRun(store:PbosPersistenceAdapter,scope:MonitorScope,key:string,job:WebsiteMonitorJob,now:number){
 if(!key.endsWith(':'+job)||!Number.isSafeInteger(now)||now<0)throw new Error('Invalid monitor claim');
 const doc=id(scope,key),token=randomUUID();
 return store.runTransaction(async tx=>{
 const old=await tx.get<Run>(MONITOR_COLLECTION,doc);
 if(old&&(old.status==='completed'||old.attempt>=3||old.leaseUntil>now))return null;
 const run:Run={scope,key,job,status:'running',token,attempt:(old?.attempt??0)+1,leaseUntil:now+300000,updatedAt:now};
 tx.set(MONITOR_COLLECTION,doc,run);return {token,attempt:run.attempt};
 });
}
export async function finishMonitorRun(store:PbosPersistenceAdapter,scope:MonitorScope,key:string,token:string,now:number,result:Run['result']|null){
 if(!Number.isSafeInteger(now)||now<0)throw new Error('Invalid completion time');
 if(result&&(result.score!==null&&(!Number.isFinite(result.score)||result.score<0||result.score>100)||result.available!==null&&typeof result.available!=='boolean'))throw new Error('Invalid monitoring result');
 return store.runTransaction(async tx=>{
 const doc=id(scope,key),old=await tx.get<Run>(MONITOR_COLLECTION,doc);
 if(!old||old.status!=='running'||old.token!==token||now>=old.leaseUntil||now<old.updatedAt)return false;
 tx.set(MONITOR_COLLECTION,doc,{...old,status:result?'completed':'failed',updatedAt:now,leaseUntil:result?0:now+60000,...(result?{result}:{})});return true;
 });
}
