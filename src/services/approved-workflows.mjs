import {check,ref,count,day,unique,dateIST} from './approved-metrics.mjs';

// Definition previews only. A persisted, approved registry and external runner are separate gates.
export const definitions=[
 ['brand','Monthly AI evidence review','monthly','Approved query set and reviewed observations'],
 ['reviews','Weekly review report','weekly','Verified original review cohort'],
 ['maps','Maps sample review','monthly','Identified listing observations'],
 ['citations','Directory review','monthly','Verified citation evidence'],
 ['website','Website availability','daily','Approved fixed public paths']
].map(([id,purpose,frequency,dependency])=>({id,purpose,frequency,dependency,zone:'Asia/Kolkata',enabled:false,approval:'owner',channel:'internal'}));
export function nextSlot(frequency,hour,after){
 check(['monthly','weekly','daily'].includes(frequency)&&count(hour)&&hour<24&&Number.isFinite(after));
 for(let i=0;i<=32;i++){
  const date=dateIST(after+i*86400000);
  if(frequency==='monthly'&&!date.endsWith('-01'))continue;
  if(frequency==='weekly'&&new Date(date).getUTCDay()!==1)continue;
  const slot=Date.parse(date+'T'+String(hour).padStart(2,'0')+':00:00+05:30');
  if(slot>after)return new Date(slot).toISOString();
 }
 throw Error('Schedule out of range');
}
export function workflows(d){
 const runs=unique(d.runs), schedules=unique(d.schedules);
 const times=new Map();
 // Only an approved internal evidence event can produce a preview. Never dispatch.
 const events=unique(d.events??[]).map(event=>{
  const schedule=schedules.find(s=>s.id===event.workflow);
  check(schedule&&event.type==='snapshot_reviewed'&&ref(event.evidenceRef)&&
   event.organizationId===d.organizationId&&event.outletId===d.outletId&&
   typeof event.at==='string'&&Date.parse(event.at)>=Date.parse(schedule.approvedAt)&&Date.parse(event.at)<=Date.parse(d.observedAt));
  const handled=runs.some(r=>r.workflow===event.workflow&&r.eventId===event.id);
  return [event.workflow,event.id,event.evidenceRef,handled?'Run already recorded':'Manual review pending'].join(' · ');
 });
 const outcomes=runs.map(r=>{
  check(schedules.some(s=>s.id===r.workflow)&&['started','completed','failed','skipped'].includes(r.state)&&
   count(r.retry)&&r.retry<=3&&typeof r.started==='string'&&Date.parse(r.started)<=Date.parse(d.observedAt));
  if(r.state==='started')check(r.ended==null);
  else check(typeof r.ended==='string'&&Date.parse(r.ended)>=Date.parse(r.started)&&Date.parse(r.ended)<=Date.parse(d.observedAt));
  const slot=Date.parse(r.started);
  times.set(r.workflow,Math.max(times.get(r.workflow)??0,slot));
  const retry=r.state==='failed'&&r.transient===true&&r.retry<3?
   'Review retry after '+new Date(Date.parse(r.ended)+60000*2**r.retry).toISOString():'No retry proposed';
  return [r.workflow,r.id,new Date(slot).toISOString(),r.state,'retry '+r.retry,retry].join(' · ');
 });
 return [...schedules.map(s=>{
  const spec=definitions.find(x=>x.id===s.id);
  check(spec&&s.zone===spec.zone&&s.channel===spec.channel&&ref(s.approvalRef)&&s.enabled===false&&
   typeof s.approvedAt==='string'&&Date.parse(s.approvedAt)<=Date.parse(d.observedAt));
  const last=times.get(s.id);
  check(!last||last>=Date.parse(s.approvedAt));
  const first=nextSlot(spec.frequency,s.hour,last??Date.parse(s.approvedAt));
  const missed=Date.parse(first)<=Date.parse(d.observedAt);
  return [spec.purpose,'Disabled',last?'Last '+new Date(last).toISOString():'No recorded run',
   missed?'Elapsed slot · manual review only':'No elapsed slot','Next preview '+nextSlot(spec.frequency,s.hour,Date.parse(d.observedAt))].join(' · ');
 }),...outcomes,...events];
}
const transitions={
 alert:{open:['acknowledged','suppressed','resolved'],acknowledged:['resolved','suppressed'],suppressed:['open'],resolved:['open']},
 advice:{review:['accepted','rejected'],accepted:['assigned','completed'],assigned:['completed'],completed:[],rejected:[]},
 recipe:{concept:['ingredients'],ingredients:['costing'],costing:['trial'],trial:['sop'],sop:['approved'],approved:['handoff'],handoff:[]}
};
export function lifecycle(kind,d){
 const graph=transitions[kind];
 check(graph);
 return unique(d.rows).map(r=>{
  check(ref(r.evidenceRef)&&Array.isArray(r.history)&&r.history.length>0&&r.history.length<=40);
  let state=null,time=0;
  for(const event of r.history){
   check(typeof event.at==='string'&&Date.parse(event.at)>time&&Date.parse(event.at)<=Date.parse(d.observedAt)&&
    ref(event.actorRef)&&ref(event.reasonCode)&&Object.hasOwn(graph,event.state));
   check(state===null?event.state===Object.keys(graph)[0]:graph[state].includes(event.state));
   if(['approved','accepted','rejected','suppressed'].includes(event.state))check(event.role==='OWNER');
   if(event.state==='assigned')check(['OWNER','MANAGER'].includes(event.assignee)&&day(event.due)&&event.due>=dateIST(Date.parse(event.at)));
   if(event.state==='handoff')check(ref(event.posReceipt)&&event.role==='OWNER');
   time=Date.parse(event.at);state=event.state;
  }
  const last=r.history.at(-1);
  const details=[r.id,r.evidenceRef,state,last.reasonCode,new Date(time).toISOString()];
  if(kind==='advice'){
   check(['low','medium','high'].includes(r.confidence)&&['P0','P1','P2'].includes(r.priority)&&ref(r.limitationCode));
   details.push(r.priority,'confidence '+r.confidence,'limit '+r.limitationCode);
   if(state==='assigned')details.push(last.assignee,last.due);
  }
  if(kind==='alert'&&state==='open'){
   check(day(r.escalateOn));
   details.push(r.escalateOn<=dateIST(Date.parse(d.observedAt))?'Escalation due':'Escalate '+r.escalateOn);
  }
  return details.join(' · ');
 });
}
// Injected server-side adapter. No bundled provider, credentials or paid fallback.
export async function draftAdvice(adapter,evidenceIds,timeout=3000){
 check(adapter?.approved===true&&adapter.maxSpendPaise===0&&typeof adapter.generate==='function'&&
  count(timeout)&&timeout>0&&timeout<=5000&&Array.isArray(evidenceIds)&&evidenceIds.length>0&&evidenceIds.length<=20&&evidenceIds.every(ref));
 const controller=new AbortController();
 let timer;
 try{
  const expiry=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('Model timeout'));},timeout);});
  const r=await Promise.race([adapter.generate({evidenceIds:[...evidenceIds],signal:controller.signal,maxSpendPaise:0}),expiry]);
  check(['review_sales','review_coverage','review_service'].includes(r.action)&&['P0','P1','P2'].includes(r.priority)&&
   ref(r.reasonCode)&&ref(r.limitationCode)&&['low','medium','high'].includes(r.confidence)&&
   Array.isArray(r.evidenceIds)&&r.evidenceIds.length>0&&r.evidenceIds.length<=20&&r.evidenceIds.every(id=>evidenceIds.includes(id)));
  const {action,priority,confidence,reasonCode,limitationCode}=r;
  return {action,priority,confidence,reasonCode,limitationCode,evidenceIds:[...new Set(r.evidenceIds)],state:'review'};
 }finally{clearTimeout(timer);}
}
