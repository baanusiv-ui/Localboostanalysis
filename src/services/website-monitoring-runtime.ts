import {createFirestoreAdminPbosAdapter} from './pbos-firestore-store.ts';
import {createPageSpeedMonitorProvider} from './website-monitoring-provider.ts';
import {createWebsiteMonitoringScheduler} from './website-monitoring-scheduler.ts';
import {publicAuditUrl} from '../config/pageSpeedEvidence.ts';
export function readWebsiteMonitoringConfig(env:Record<string,string|undefined>){
 if(env.NODE_ENV==='test'||env.PBOS_WEBSITE_MONITOR_ENABLED!=='1')return null;
 const scope={organizationId:env.PBOS_WEBSITE_MONITOR_ORG_ID?.trim()||'',outletId:env.PBOS_WEBSITE_MONITOR_OUTLET_ID?.trim()||'',websiteId:env.PBOS_WEBSITE_MONITOR_SITE_ID?.trim()||''};
 if(!Object.values(scope).every(v=>/^[A-Za-z0-9_-]{1,128}$/.test(v)))throw new Error('Invalid monitoring scope');
 return {scope,url:publicAuditUrl(env.PBOS_WEBSITE_MONITOR_URL||'')};
}
export function startConfiguredWebsiteMonitoring(env:Record<string,string|undefined>):()=>Promise<void>{
 try{
 const config=readWebsiteMonitoringConfig(env);
 if(!config)return async()=>{};
 const scheduler=createWebsiteMonitoringScheduler({store:createFirestoreAdminPbosAdapter(),scope:config.scope,provider:createPageSpeedMonitorProvider(config),enabled:true,onError:()=>console.error('Website monitoring tick failed')});
 scheduler.start();return ()=>scheduler.stop();
 }catch{console.error('Website monitoring disabled: invalid configuration or unavailable adapter');return async()=>{};}
}
