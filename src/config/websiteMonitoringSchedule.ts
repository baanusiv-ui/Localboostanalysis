// Pure scheduling policy; execution and durable claims belong to the server scheduler.
export const WEBSITE_MONITORING_JOBS=[
 {id:'availability',hour:5,minute:30,weekday:null},
 {id:'pagespeed',hour:6,minute:0,weekday:1},
 {id:'owner-summary',hour:7,minute:0,weekday:1}
] as const;
export function dueWebsiteJobs(now:Date, completedKeys:ReadonlySet<string>,enabled=false){
 if(!enabled||!Number.isFinite(now.getTime()))return [];
 const local=new Date(now.getTime()+330*60000);
 const day=local.toISOString().slice(0,10);
 const minute=local.getUTCHours()*60+local.getUTCMinutes();
 return WEBSITE_MONITORING_JOBS.filter(j=>(j.weekday===null||j.weekday===local.getUTCDay())&&minute>=j.hour*60+j.minute).map(j=>({...j,key:day+':'+j.id})).filter(j=>!completedKeys.has(j.key));
}
export function performanceDeterioration(previous:number|null,current:number|null,threshold=10){
 if(previous===null||current===null||![previous,current].every(v=>Number.isFinite(v)&&v>=0&&v<=100)||!Number.isFinite(threshold)||threshold<=0)return null;
 const drop=previous-current;
 return {drop,alert:drop>=threshold};
}
