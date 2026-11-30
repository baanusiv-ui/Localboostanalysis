import {createHash} from 'node:crypto';
import {publicAuditUrl} from '../config/pageSpeedEvidence.ts';
import type {MonitorScope} from './website-monitoring-store.ts';
import type {PbosPersistenceAdapter} from './pbos-firestore-store.ts';
export const MONITOR_CONFIG_COLLECTION='pbosWebsiteMonitorConfig';
export type WebsiteMonitorConfig={scope:MonitorScope;url:string;enabled:boolean;updatedAt:number};
function key(scope:MonitorScope){
 const parts=[scope.organizationId,scope.outletId,scope.websiteId];
 if(!parts.every(v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=128))throw new Error('Invalid monitoring scope');
 return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}
export async function readWebsiteMonitorConfig(store:PbosPersistenceAdapter,scope:MonitorScope):Promise<WebsiteMonitorConfig|null>{
 const config=await store.getDoc<WebsiteMonitorConfig>(MONITOR_CONFIG_COLLECTION,key(scope));
 if(!config)return null;
 if(key(config.scope)!==key(scope)||typeof config.enabled!=='boolean'||!Number.isSafeInteger(config.updatedAt)||config.updatedAt<0||publicAuditUrl(config.url)!==config.url)throw new Error('Invalid stored monitoring configuration');
 return config;
}
// Server-only persistence primitive. Caller must authorize owner and verify website ownership before enabling.
export async function saveWebsiteMonitorConfig(store:PbosPersistenceAdapter,scope:MonitorScope,input:{url:string;enabled:boolean},now=Date.now()){
 const id=key(scope);
 if(typeof input.enabled!=='boolean'||!Number.isSafeInteger(now)||now<0)throw new Error('Invalid monitoring configuration');
 const config:WebsiteMonitorConfig={scope:{...scope},url:publicAuditUrl(input.url),enabled:input.enabled,updatedAt:now};
 await store.runTransaction(async tx=>{
 const previous=await tx.get<WebsiteMonitorConfig>(MONITOR_CONFIG_COLLECTION,id);
 if(previous&&previous.updatedAt>now)throw new Error('Stale monitoring configuration');
 tx.set(MONITOR_CONFIG_COLLECTION,id,config);
 });
 return config;
}
