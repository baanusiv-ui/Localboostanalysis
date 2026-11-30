export type WebsiteMonitorJob='availability'|'performance'|'summary';
export function dueWebsiteMonitorJobs(now:Date):{job:WebsiteMonitorJob;key:string}[]{
 if(!Number.isFinite(now.getTime()))return [];
 const ist=new Date(now.getTime()+330*60000);
 const day=ist.toISOString().slice(0,10);
 const minute=ist.getUTCHours()*60+ist.getUTCMinutes();
 const jobs:WebsiteMonitorJob[]=[];
 if(minute>=330)jobs.push('availability');
 if(ist.getUTCDay()===1&&minute>=360)jobs.push('performance');
 if(ist.getUTCDay()===1&&minute>=420)jobs.push('summary');
 return jobs.map(job=>({job,key:day+':'+job}));
}
export function performanceDeterioration(previous:number|null,current:number|null):boolean{
 return previous!==null&&current!==null&&Number.isFinite(previous)&&Number.isFinite(current)&&previous>=0&&previous<=100&&current>=0&&current<=100&&previous-current>=10;
}
