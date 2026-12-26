// Owner-recorded closed intervals only. Never infer start/end from recorded_at or a legacy duration.
const minute=60000;
function minuteTime(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/.test(value))throw Error('Invalid interval timestamp');
 const ms=Date.parse(value);
 if(!Number.isFinite(ms)||new Date(ms).toISOString()!==value)throw Error('Invalid interval timestamp');
 return ms;
}
export function normalizeDowntimeInterval(value,downtimeMinutes,now=Date.now()){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==4||
 value.version!==1||typeof value.assetReference!=='string'||!/^[A-Z0-9][A-Z0-9_-]{0,39}$/.test(value.assetReference))throw Error('Invalid downtime interval');
 const start=minuteTime(value.startAt),end=minuteTime(value.endAt);
 if(end<=start||end>now||end-start>10080*minute||(end-start)/minute!==downtimeMinutes)throw Error('Invalid interval duration');
 return {version:1,assetReference:value.assetReference,startAt:value.startAt,endAt:value.endAt};
}
export function istMinuteToUtc(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))throw Error('Invalid IST minute');
 const ms=Date.parse(value+':00+05:30');
 if(!Number.isFinite(ms)||new Date(ms+330*minute).toISOString().slice(0,16)!==value)throw Error('Invalid IST minute');
 return new Date(ms).toISOString();
}
function unionMinutes(intervals){
 if(!intervals.length)return null;
 const sorted=intervals.map(i=>[Date.parse(i.startAt),Date.parse(i.endAt)]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 let [start,end]=sorted[0],total=0;
 for(const [s,e] of sorted.slice(1)){if(s<=end)end=Math.max(end,e);else{total+=end-start;start=s;end=e;}}
 return (total+end-start)/minute;
}
export function summarizeDowntime(rows,now=Date.now()){
 const intervals=[],groups=new Map();
 let observations=0,missing=0;
 for(const row of rows){
  if(row.category!=='Breakdown')continue;
  observations++;
  if(row.downtimeInterval===undefined){missing++;continue;}
  const v=normalizeDowntimeInterval(row.downtimeInterval,row.breakdown?.downtimeMinutes,now);
  intervals.push(v);
  const group=groups.get(v.assetReference)??[];group.push(v);groups.set(v.assetReference,group);
 }
 return {observations,missing,intervalCount:intervals.length,anyRecordedMinutes:unionMinutes(intervals),
  assets:[...groups.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([assetReference,values])=>({assetReference,intervalCount:values.length,unionMinutes:unionMinutes(values)}))};
}
