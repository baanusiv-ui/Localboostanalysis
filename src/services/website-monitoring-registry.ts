import {createHash} from 'node:crypto';
import {publicAuditUrl} from '../config/pageSpeedEvidence.ts';
import type {MonitorScope} from './website-monitoring-store.ts';
import type {PbosPersistenceAdapter} from './pbos-firestore-store.ts';
import type {VerifiedWebsiteLookup} from './website-monitoring-access.ts';
export const WEBSITE_REGISTRY_COLLECTION='pbosVerifiedMonitorWebsites';
export type VerifiedWebsiteRecord={scope:MonitorScope;url:string;verified:boolean;verifiedAt:number;expiresAt:number;revokedAt?:number};
export function websiteRegistryKey(scope:MonitorScope){
 const parts=[scope.organizationId,scope.outletId,scope.websiteId];
 if(!parts.every(v=>typeof v==='string'&&v.length>0&&v.length<=128&&v.trim()===v))throw new Error('Invalid website scope');
 return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}
// Read only. Records must be provisioned by a trusted ownership verification workflow.
export function createVerifiedWebsiteLookup(store:PbosPersistenceAdapter,clock:()=>number=Date.now):VerifiedWebsiteLookup{
 return async scope=>{
 const key=websiteRegistryKey(scope);
 const record=await store.getDoc<VerifiedWebsiteRecord>(WEBSITE_REGISTRY_COLLECTION,key);
 const now=clock();
 if(!record||record.verified!==true||record.revokedAt!==undefined||!Number.isSafeInteger(now)||!Number.isSafeInteger(record.verifiedAt)||!Number.isSafeInteger(record.expiresAt)||record.verifiedAt<0||record.verifiedAt>now||record.expiresAt<=now)return null;
 if(websiteRegistryKey(record.scope)!==key)return null;
 try{if(publicAuditUrl(record.url)!==record.url)return null;}catch{return null;}
 return {scope:{...scope},url:record.url,verified:true};
 };
}
