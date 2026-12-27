// Versioned advisory momentum model, not a business health score or revenue forecast.
export const indexVersion='digital-momentum-v1';
export const growthPillars=[
 {id:'search',label:'Search visibility',metric:'Search Console impressions',weight:20,section:'Search Intelligence'},
 {id:'local',label:'Local visibility',metric:'GBP daily impressions',weight:20,section:'Local Intelligence'},
 {id:'social',label:'Social engagement',metric:'Facebook post engagements',weight:20,section:'Social & Content Intelligence'},
 {id:'website',label:'Website traffic',metric:'GA4 sessions',weight:20,section:'Conversion Intelligence'},
 {id:'reviews',label:'Review growth',metric:'Verified new reviews',weight:20,section:'Reputation & Sentiment'}
];
const dayMs=86400000,iso=n=>new Date(n).toISOString().slice(0,10);
const count=v=>Number.isSafeInteger(v)&&v>=0;
export function growthWindows(end,now=Date.now()){
 const today=iso(now+19800000),defaultEnd=iso(Date.parse(today)-3*dayMs);
 const e=end===undefined?defaultEnd:end;
 if(typeof e!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(e)||!Number.isFinite(Date.parse(e))||iso(Date.parse(e))!==e||e>=today||Date.parse(today)-Date.parse(e)>90*dayMs)throw Error('Invalid completed date');
 const n=Date.parse(e);
 return {current:{startDate:iso(n-6*dayMs),endDate:e},previous:{startDate:iso(n-13*dayMs),endDate:iso(n-7*dayMs)}};
}
export function summarizeGrowthIndex(evidence){
 const pillars=growthPillars.map(p=>{
  const v=evidence[p.id];
  if(!v||v.state!=='reported'||!count(v.current)||!count(v.previous))return {...p,state:v?.state==='blocked'?'blocked':v?.state==='invalid'?'invalid':v?.state==='stale'?'stale':'missing',current:null,previous:null,deltaPct:null,component:null};
  if(v.previous===0)return {...p,state:'zero_baseline',current:v.current,previous:0,deltaPct:null,component:null};
  const deltaPct=100*(v.current-v.previous)/v.previous;
  return {...p,state:'reported',current:v.current,previous:v.previous,deltaPct,component:50+Math.max(-100,Math.min(100,deltaPct))/2};
 });
 const eligible=pillars.filter(p=>p.component!==null).length;
 // Never reweight missing components; all five comparable sources are required.
 return {version:indexVersion,eligible,total:pillars.length,index:eligible===pillars.length?Math.round(pillars.reduce((n,p)=>n+p.component*p.weight/100,0)*10)/10:null,pillars};
}
export function dailyPeriod(rows,window,now=Date.now()){
 if(!Array.isArray(rows))return {state:'invalid'};
 const expected=Array.from({length:7},(_,i)=>iso(Date.parse(window.startDate)+i*dayMs));
 if(expected[6]!==window.endDate)return {state:'invalid'};
 const selected=rows.filter(r=>expected.includes(r?.day));
 if(selected.length!==7||new Set(selected.map(r=>r.day)).size!==7)return {state:'missing'};
 if(selected.some(r=>!count(r.impressions)||typeof r.retrievedAt!=='string'||!Number.isFinite(Date.parse(r.retrievedAt))||Date.parse(r.retrievedAt)>now+60000))return {state:'invalid'};
 if(selected.some(r=>now-Date.parse(r.retrievedAt)>14*dayMs))return {state:'stale'};
 if(selected.some(r=>Date.parse(r.retrievedAt)<Date.parse(r.day)-19800000))return {state:'invalid'};
 const total=selected.reduce((v,r)=>v+r.impressions,0);
 return count(total)?{state:'reported',value:total}:{state:'invalid'};
}
