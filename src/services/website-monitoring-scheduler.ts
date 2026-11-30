import type {PbosPersistenceAdapter} from './pbos-firestore-store.ts';
import type {MonitorScope} from './website-monitoring-store.ts';
import {runWebsiteMonitoring,type MonitorProvider} from './website-monitoring-worker.ts';
export function createWebsiteMonitoringScheduler(options:{store:PbosPersistenceAdapter;scope:MonitorScope;provider:MonitorProvider;enabled:boolean;onError:(error:unknown)=>void;clock?:()=>number}){
 let timer:ReturnType<typeof setInterval>|undefined;
 let active:Promise<void>|undefined;
 let stopped=true;
 async function tick(){
 if(stopped||!options.enabled||active)return;
 active=(async()=>{try{await runWebsiteMonitoring(options.store,options.scope,options.provider,options.clock);}catch(error){options.onError(error);}})();
 try{await active;}finally{active=undefined;}
 }
 return {start(){if(!options.enabled||!stopped)return;stopped=false;timer=setInterval(()=>{void tick();},60000);void tick();},async stop(){stopped=true;if(timer)clearInterval(timer);timer=undefined;await active;},tick};
}
