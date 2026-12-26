// Read-only review prompts for recorded observations, not an incident/task lifecycle.
export function facilityReviewQueue(rows,now=Date.now()){
 const today=new Date(now+330*60000).toISOString().slice(0,10);
 const seen=new Set(),items=[];
 for(const row of rows){
  if(!row||typeof row.eventId!=='string'||seen.has(row.eventId))continue;
  seen.add(row.eventId);
  if(!['OPEN','FAIL'].includes(row.status))continue;
  const due=typeof row.dueDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(row.dueDate)&&Number.isFinite(Date.parse(row.dueDate))&&new Date(row.dueDate).toISOString().slice(0,10)===row.dueDate?row.dueDate:null;
  const urgency=due&&due<today?'overdue':due===today?'due_today':row.status==='FAIL'?'failed_observation':null;
  if(!urgency)continue;
  items.push({eventId:row.eventId,title:row.title,category:row.category,status:row.status,dueDate:due,recordedAt:row.recordedAt,urgency});
 }
 const order={overdue:0,due_today:1,failed_observation:2};
 return {asOf:today,items:items.sort((a,b)=>order[a.urgency]-order[b.urgency]||(a.dueDate??'9999').localeCompare(b.dueDate??'9999')||a.eventId.localeCompare(b.eventId))};
}
