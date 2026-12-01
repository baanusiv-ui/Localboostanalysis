import {verifyOrganisationScope,verifyOutletAccess,isPrivilegedAdminRole} from '../lib/pbos-rbac.ts';
import {publicAuditUrl} from '../config/pageSpeedEvidence.ts';
import {readWebsiteMonitorConfig,saveWebsiteMonitorConfig} from './website-monitoring-config.ts';
import type {MonitorScope} from './website-monitoring-store.ts';
import type {PbosPersistenceAdapter} from './pbos-firestore-store.ts';
export interface VerifiedMonitorActor {role:string;organizationId:number;authorizedOutletIds:string[]}
export type VerifiedWebsiteLookup=(scope:MonitorScope)=>Promise<{scope:MonitorScope;url:string;verified:boolean}|null>;
// Actor and lookup must come from authenticated server context, never request payload.
export function createWebsiteMonitoringAccess(store:PbosPersistenceAdapter,lookup:VerifiedWebsiteLookup){
 async function authorize(actor:VerifiedMonitorActor,scope:MonitorScope){
 if(!isPrivilegedAdminRole(actor.role)||!verifyOrganisationScope({requestedOrganisationId:scope.organizationId,verifiedOrganisationId:actor.organizationId}).allowed||String(actor.organizationId)!==scope.organizationId)throw new Error('Monitoring access denied');
 const outlet=verifyOutletAccess({role:actor.role,requestedOutletId:scope.outletId,authorizedOutletIds:actor.authorizedOutletIds});
 if(!outlet.allowed||outlet.outletId!==scope.outletId)throw new Error('Monitoring access denied');
 const site=await lookup(scope);
 if(!site||site.verified!==true||site.scope.organizationId!==scope.organizationId||site.scope.outletId!==scope.outletId||site.scope.websiteId!==scope.websiteId)throw new Error('Website ownership not verified');
 return publicAuditUrl(site.url);
 }
 return {async read(actor:VerifiedMonitorActor,scope:MonitorScope){await authorize(actor,scope);return readWebsiteMonitorConfig(store,scope);},async save(actor:VerifiedMonitorActor,scope:MonitorScope,enabled:boolean){const url=await authorize(actor,scope);return saveWebsiteMonitorConfig(store,scope,{url,enabled});}};
}
