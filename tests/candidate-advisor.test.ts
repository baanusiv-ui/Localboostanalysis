import test from 'node:test';
import assert from 'node:assert/strict';
import {advisorDays,posAdvice,growthAdvice} from '../src/lib/candidateAdvisor';
import {growthWindows,summarizeGrowthIndex} from '../src/services/growth-index-evidence.mjs';
import type {ExchangeLoad} from '../src/lib/executivePosExchange';
const now=Date.now(),end=growthWindows().current.endDate;
const days=advisorDays(end);
const rows=days.map((day,i)=>({id:1,restaurantId:0,periodDate:day,periodType:'daily' as const,grossSales:0,netSales:0,orderCount:i<7?4:2,avgOrderValue:0,dedupeKey:day,sourceProvider:'pos_candidate_exchange',syncedAt:new Date(now).toISOString()}));
const load:ExchangeLoad={rows,missingDays:[],failedDays:[],disabled:false};
test('daily POS advice needs complete closed-date positive coverage and exact revisions',()=>{
 const a=posAdvice(load,end,now);assert.equal(a[0].id,'pos-decline');assert.match(a[0].evidence,/14 current \/ 28 prior/);
 assert.equal(posAdvice({...load,rows:rows.slice(1)},end,now)[0].kind,'coverage');
 assert.equal(posAdvice({...load,rows:[...rows,rows[0]]},end,now)[0].kind,'coverage');
 assert.equal(posAdvice({...load,rows:rows.map(r=>({...r,syncedAt:r.periodDate+'T00:00:00Z'}))},end,now)[0].kind,'coverage');
 assert.equal(posAdvice({...load,rows:rows.map(r=>({...r,syncedAt:new Date(now-2*86400000).toISOString()}))},end,now)[0].kind,'coverage');
 assert.equal(posAdvice({...load,rows:rows.map(r=>({...r,orderCount:0}))},end,now)[0].id,'pos-baseline');
 assert.equal(posAdvice({...load,disabled:true},end,now)[0].kind,'coverage');
 assert.equal(posAdvice({...load,rows:rows.map(r=>({...r,orderCount:4}))},end,now).length,0);
});
test('growth rules use only reported adequate baselines; no invented missing score',()=>{
 const r={...growthWindows(end),...summarizeGrowthIndex({search:{state:'reported',current:6,previous:12},local:{state:'reported',current:0,previous:0},social:{state:'reported',current:0,previous:1},website:{state:'stale'},reviews:{state:'blocked'}})};
 const advice=growthAdvice(r,end);assert.equal(advice.filter(x=>x.kind==='review').length,1);assert.equal(advice[0].section,'Search Intelligence');assert.match(advice[0].evidence,/-50.0%/);assert.equal(advice.filter(x=>x.kind==='coverage').length,4);
 assert.equal(growthAdvice(null,end)[0].kind,'coverage');
});
test('foreign provider cannot drive a POS recommendation',()=>{
 assert.equal(posAdvice({...load,rows:rows.map(r=>({...r,sourceProvider:'other'}))},end,now)[0].kind,'coverage');
});
