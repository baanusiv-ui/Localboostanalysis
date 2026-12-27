import {check,ref,count,day,unique,dateIST} from './approved-metrics.mjs';
const plus=(date,days)=>new Date(Date.parse(date)+days*86400000).toISOString().slice(0,10);
export function assets(d,asOf){
 return unique(d.rows).map(r=>{
  check([r.type,r.zone,r.model,r.evidenceRef].every(ref)&&day(r.purchased)&&r.purchased<=asOf&&day(r.warrantyEnd)&&
   r.warrantyEnd>=r.purchased&&day(r.lastService)&&r.lastService>=r.purchased&&r.lastService<=asOf&&
   count(r.intervalDays)&&r.intervalDays>0&&r.intervalDays<=3650&&['active','repair','retired'].includes(r.status));
  const due=plus(r.lastService,r.intervalDays);
  return [r.id,r.type,r.zone,r.model,r.status,'warranty through '+r.warrantyEnd,
   r.status==='retired'?'Service inactive':(due<asOf?'Service overdue ':due===asOf?'Service due today ':'Next service ')+due,r.evidenceRef].join(' · ');
 });
}
export function licences(d,asOf){
 return unique(d.rows).map(r=>{
  check(ref(r.documentRef)&&day(r.issue)&&day(r.expiry)&&r.issue<=asOf&&r.issue<=r.expiry&&typeof r.verified==='boolean');
  check(['pass','fail','pending'].includes(r.inspection)&&(r.inspection!=='fail'||ref(r.correctiveActionRef)));
  return [r.id,r.documentRef,r.verified?'Verified reference':'Unverified reference',r.expiry<asOf?'Expired':r.expiry<=plus(asOf,30)?'Expires within 30 days':'Expires',r.expiry,
   'Inspection '+r.inspection,...(r.inspection==='fail'?['Action '+r.correctiveActionRef]:[])].join(' · ');
 });
}
export function footfall(d,asOf){
 check(d.status==='connected'&&d.privateLinkVerified===true&&ref(d.deviceRef)&&d.day===asOf&&
  [d.entriesToday,d.exitsToday,d.estimatedLiveOccupancy,d.openingOccupancy].every(count)&&
  count(d.openingOccupancy+d.entriesToday)&&d.openingOccupancy+d.entriesToday-d.exitsToday===d.estimatedLiveOccupancy);
 const rows=unique(d.hourlyFootfall,'hour',24);
 const hour=Number(new Date(Date.parse(d.observedAt)+19800000).toISOString().slice(11,13));
 check(rows.length===hour+1&&rows.every((r,i)=>r.hour===String(i).padStart(2,'0')&&count(r.entries)&&count(r.exits)));
 let inside=d.openingOccupancy,ins=0,outs=0;
 for(const r of rows){
  inside+=r.entries-r.exits;ins+=r.entries;outs+=r.exits;
  check(count(inside)&&count(ins)&&count(outs));
 }
 check(ins===d.entriesToday&&outs===d.exitsToday);
 const health=d.cameraHealth;
 check(!health||[health.decodedFps,health.inferenceFps].every(n=>Number.isFinite(n)&&n>=0));
 return ['IN '+ins+' · OUT '+outs+' · estimated occupancy '+inside,
  health?'Camera decode / inference FPS '+health.decodedFps+' / '+health.inferenceFps+(health.processingError?' · error reported':''):'Camera health unavailable',
  ...rows.map(r=>r.hour+':00 IST · '+r.entries+' in · '+r.exits+' out')];
}
export function reputation(d,asOf){
 const rows=unique(d.rows);
 const totals=new Map(),ratings=[0,0,0,0,0];
 for(const r of rows){
  check(day(r.created)&&r.created<=asOf&&count(r.rating)&&r.rating>=1&&r.rating<=5&&
    ['positive','neutral','negative','uncertain'].includes(r.sentiment)&&['food','service','value','cleanliness','other'].includes(r.theme)&&
    ['unanswered','draft','approved','posted'].includes(r.reply)&&ref(r.evidenceRef)&&(r.reply!=='posted'||ref(r.receiptRef)));
  ratings[r.rating-1]++;
  const key=r.theme+' / '+r.sentiment;
  totals.set(key,(totals.get(key)??0)+1);
 }
 return rows.length?['Reviewed sample '+rows.length+' · stars 1 to 5 · '+ratings.join(' / '),
  ...Array.from(totals,([k,n])=>k+' · '+n),...rows.map(r=>r.created+' · '+r.evidenceRef+' · '+r.theme+' / '+r.sentiment+' · reply '+r.reply)]:[];
}
export function inbox(d){
 return unique(d.rows).map(r=>{
  check(count(r.unread)&&['owner','staff','unassigned'].includes(r.assigned)&&['granted','revoked','unknown'].includes(r.consent)&&
   ['draft','pending','delivered','failed'].includes(r.delivery)&&(r.delivery!=='delivered'||ref(r.receiptRef)));
  return [r.id,r.unread+' unread',r.assigned,'consent '+r.consent,r.delivery].join(' · ');
 });
}
export function outlet(d){
 check(d.zone==='Asia/Kolkata'&&d.currency==='INR'&&ref(d.profileVersion));
 const rows=unique(d.hours);
 check(rows.length===7);
 const time=s=>typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s);
 return ['IST · INR · '+d.profileVersion,...rows.map(r=>{
  check(['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].includes(r.id));
  if(r.closed===true){check(r.open==null&&r.close==null);return r.id+' · Closed';}
  check(time(r.open)&&time(r.close)&&r.open<r.close);
  return r.id+' · '+r.open+' – '+r.close;
 })];
}
export function instagram(d,asOf){
 check(ref(d.accountRef)&&d.readApproved===true&&day(d.start)&&day(d.end)&&d.start<=d.end&&d.end<=asOf&&[d.reach,d.impressions,d.interactions].every(count));
 return [d.accountRef+' · '+d.start+' – '+d.end,'Reach '+d.reach+' · impressions '+d.impressions+' · interactions '+d.interactions];
}
export function calendar(d){
 const keys=new Set();
 return unique(d.rows).map(r=>{
  check(ref(r.dedupeKey)&&!keys.has(r.dedupeKey)&&day(r.scheduledDay)&&['draft','approved','published','failed'].includes(r.state));
  keys.add(r.dedupeKey);
  check(r.state==='draft'||ref(r.approvalRef));
  check(r.state==='published'?ref(r.receiptRef):r.receiptRef==null);
  return [r.scheduledDay,r.id,r.state,r.receiptRef??'No publication receipt'].join(' · ');
 });
}
