import {growthWindows} from '../services/growth-index-evidence.mjs';
import {addDays} from './executiveDashboard';
import type {ExchangeLoad} from './executivePosExchange';
import type {GrowthIndexReport} from '../components/intelligence/CandidateGrowthIndex';

export const declineThreshold=-15;
export const minimumPriorCount=10;
export type Advice={id:string;section:string;kind:'review'|'coverage';title:string;evidence:string;action:string};
export const advisorDays=(end:string)=>Array.from({length:14},(_,i)=>addDays(end,i-13));
export function posAdvice(load:ExchangeLoad|null,end:string,now=Date.now()):Advice[]{
 const days=advisorDays(end), rows=new Map<string,ExchangeLoad['rows'][number]>();
 let invalid=false;
 for(const r of load?.rows??[]){
  const published=Date.parse(r.syncedAt);
  const dayEnd=Date.parse(r.periodDate+'T18:30:00.000Z');
  if(r.sourceProvider!=='pos_candidate_exchange'||r.periodType!=='daily'||!days.includes(r.periodDate)||rows.has(r.periodDate)||!Number.isSafeInteger(r.id)||r.id<1||!Number.isSafeInteger(r.orderCount)||r.orderCount<0||!Number.isFinite(published)||published<dayEnd||published>now){invalid=true;continue;}
  rows.set(r.periodDate,r);
 }
 const coverage=days.filter(d=>rows.has(d)).length;
 const source='POS candidate daily exchange (non-authoritative)';
 const range=days[0]+' – '+end+' IST';
 const evidence=source+' · '+range+' · '+coverage+'/14 completed-day records';
 const coverageAdvice=(reason:string):Advice=>({id:'pos-coverage',kind:'coverage',section:'Sales Intelligence',title:'Check POS sales evidence',evidence:evidence+' · '+reason,action:'Reconcile missing, unpublished or invalid daily snapshots in POS before drawing a sales conclusion.'});
 if(!load||load.disabled||load.failedDays.length||load.missingDays.length||invalid||coverage!==14)return [coverageAdvice(load?.disabled?'Exchange disabled':'Incomplete or unavailable comparison')];
 const values=days.map(d=>rows.get(d)!);
 const newest=Math.max(...values.map(r=>Date.parse(r.syncedAt)));
 // Historical snapshots may legitimately be old. Do not present an old exchange as current advice.
 if(now-newest>86400000)return [coverageAdvice('Latest publication older than 24 hours')];
 const prior=values.slice(0,7).reduce((n,r)=>n+r.orderCount,0),current=values.slice(7).reduce((n,r)=>n+r.orderCount,0);
 if(!Number.isSafeInteger(prior)||!Number.isSafeInteger(current))return [coverageAdvice('Invalid aggregate count')];
 const detail=evidence+' · '+values.map(r=>r.periodDate+' r'+r.id).join(', ')+' · latest publication '+new Date(newest).toISOString();
 if(prior<minimumPriorCount)return [{id:'pos-baseline',kind:'coverage',section:'Sales Intelligence',title:'Insufficient bill-count baseline',evidence:detail+' · '+current+' current / '+prior+' prior bills',action:'Collect more completed-day coverage before interpreting percentage change.'}];
 const delta=100*(current-prior)/prior;
 return delta<=declineThreshold?[{id:'pos-decline',kind:'review',section:'Sales Intelligence',title:'Review decline in recorded bills',evidence:detail+' · '+current+' current / '+prior+' prior bills ('+delta.toFixed(1)+'%)',action:'Compare daily bill counts and outlet opening hours in POS; investigate demand and closures without assuming a cause.'}]:[];
}
const actions:Record<string,string>={search:'Review the measured queries and landing pages; check local relevance and indexing.',local:'Compare GBP performance and verify the location profile and opening status.',social:'Compare actual post engagement and recent content; inspect what changed.',website:'Review measured traffic sources and landing pages before changing a campaign.',reviews:'Review the verified creation cohorts and response history; check the review-request process.'};
export function growthAdvice(report:GrowthIndexReport|null,end:string):Advice[]{
 const w=growthWindows(end);
 const source='Stored Windsor.ai provider imports · '+w.previous.startDate+' – '+w.current.endDate+' IST';
 if(!report)return [{id:'growth-coverage',kind:'coverage',section:'Growth Overview',title:'Growth evidence unavailable',evidence:source,action:'Check the retained evidence sources and scoped connection readiness.'}];
 return report.pillars.flatMap((p):Advice[]=>{
  const evidence=source+' · '+p.metric;
  if(p.state!=='reported'||p.previous===null||p.previous<minimumPriorCount||p.current===null||p.deltaPct===null)return [{id:p.id+'-coverage',kind:'coverage',section:p.section,title:'Check '+p.label.toLowerCase()+' evidence',evidence:evidence+' · '+p.state+' · '+(p.current??'unavailable')+' current / '+(p.previous??'unavailable')+' prior',action:'Verify exact period coverage, freshness and the minimum prior count before interpreting change.'}];
  if(p.deltaPct>declineThreshold)return [];
  return [{id:p.id+'-decline',kind:'review',section:p.section,title:'Review decline in '+p.label.toLowerCase(),evidence:evidence+' · '+p.current+' current / '+p.previous+' prior ('+p.deltaPct.toFixed(1)+'%) · passed 14-day import freshness rule',action:actions[p.id]??'Review the owning source.'}];
 });
}
