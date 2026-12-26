// Explicit cumulative manual meter series, separate from legacy ambiguous kWh observations.
const ref=/^[A-Z0-9][A-Z0-9_-]{0,39}$/;
export function normalizeMeterObservation(raw,kwh,now=Date.now()){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==4||raw.version!==1||
 typeof raw.meterReference!=='string'||!ref.test(raw.meterReference)||typeof raw.counterCycle!=='string'||!ref.test(raw.counterCycle)||
 typeof raw.observedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/.test(raw.observedAt)||
 typeof kwh!=='number'||!Number.isFinite(kwh)||kwh<0||kwh>1000000)throw Error('Invalid cumulative reading');
 const time=Date.parse(raw.observedAt);
 if(!Number.isFinite(time)||new Date(time).toISOString()!==raw.observedAt||time>now)throw Error('Invalid cumulative reading time');
 return {version:1,meterReference:raw.meterReference,counterCycle:raw.counterCycle,observedAt:raw.observedAt};
}
export function summarizeMeterReadings(rows,now=Date.now()){
 let legacyCount=0;const groups=new Map();
 for(const r of rows){
  if(r.category!=='Energy reading')continue;
  if(r.meterObservation===undefined){legacyCount++;continue;}
  const m=normalizeMeterObservation(r.meterObservation,r.kwh,now);
  const key=JSON.stringify([m.meterReference,m.counterCycle]);
  let group=groups.get(key);if(!group){group={meterReference:m.meterReference,counterCycle:m.counterCycle,values:new Map(),conflict:false};groups.set(key,group);}
  const prior=group.values.get(m.observedAt);
  if(prior!==undefined&&prior!==r.kwh)group.conflict=true;
  else group.values.set(m.observedAt,r.kwh);
 }
 return {legacyCount,series:[...groups.values()].map(g=>{
  const values=[...g.values.entries()].sort(([a],[b])=>a.localeCompare(b));
  const first=values[0],last=values.at(-1);
  const decrease=values.some((v,i)=>i>0&&v[1]<values[i-1][1]);
  const state=g.conflict?'conflicting':decrease?'reset_or_error':values.length<2?'insufficient':'reported';
  return {meterReference:g.meterReference,counterCycle:g.counterCycle,observations:values.length,state,startAt:first[0],endAt:last[0],consumptionKwh:state==='reported'?last[1]-first[1]:null};
 })};
}
