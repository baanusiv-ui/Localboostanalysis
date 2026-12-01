import type {PbosPersistenceAdapter} from './pbos-firestore-store.ts';
import {claimMonitorRun,finishMonitorRun,type MonitorScope,type MonitorResult} from './website-monitoring-store.ts';
import {dueWebsiteMonitorJobs,type WebsiteMonitorJob} from '../config/websiteMonitoringSchedule.ts';
export interface MonitorProvider {
 supportedJobs?:readonly WebsiteMonitorJob[];
 measure(scope:MonitorScope,job:WebsiteMonitorJob,signal:AbortSignal):Promise<MonitorResult>;
}
export async function runWebsiteMonitoring(store:PbosPersistenceAdapter,scope:MonitorScope,provider:MonitorProvider,clock:()=>number=Date.now){
 const outcomes:{key:string;status:'skipped'|'completed'|'failed'|'lease-lost'}[]=[];
 for(const {key,job} of dueWebsiteMonitorJobs(new Date(clock()))){
  if(provider.supportedJobs&&!provider.supportedJobs.includes(job)){outcomes.push({key,status:'skipped'});continue;}
  const claim=await claimMonitorRun(store,scope,key,job,clock());
  if(!claim){outcomes.push({key,status:'skipped'});continue;}
  const controller=new AbortController();
  let timer:ReturnType<typeof setTimeout>|undefined;
  let result:Awaited<ReturnType<MonitorProvider['measure']>>|null=null;
  try{
   result=await Promise.race([provider.measure(scope,job,controller.signal),new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error('Monitoring timeout'));},90000);})]);
   if(!result||(result.score!==null&&(!Number.isFinite(result.score)||result.score<0||result.score>100))||(result.available!==null&&typeof result.available!=='boolean'))result=null;
  }catch{result=null;}finally{if(timer)clearTimeout(timer);controller.abort();}
  const saved=await finishMonitorRun(store,scope,key,claim.token,clock(),result);
  outcomes.push({key,status:saved?(result?'completed':'failed'):'lease-lost'});
 }
 return outcomes;
}
