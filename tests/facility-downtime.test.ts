import {test} from 'node:test';
import assert from 'node:assert/strict';
import {istMinuteToUtc,normalizeDowntimeInterval,summarizeDowntime} from '../src/services/facility-downtime.mjs';
import {validateFacilityEvent} from '../src/services/candidate-facilities-router.mjs';
const now=Date.parse('2026-12-27T10:00:00Z');
const start='2026-12-26T00:00:00.000Z',end='2026-12-26T01:00:00.000Z';
const interval={version:1,assetReference:'BOILER-1',startAt:start,endAt:end};
const event={eventId:'10000000-0000-4000-8000-000000000001',kind:'equipment',category:'Breakdown',title:'Boiler',zone:'Kitchen',status:'COMPLETED',dueDate:null,notes:'',kwh:null,breakdown:{downtimeMinutes:60,severity:'HIGH',cause:'Manual observation',correctiveAction:'Inspected'}};
test('IST input and interval validation refuse impossible dates, future, mismatched durations and unscoped fields',()=>{
 assert.equal(istMinuteToUtc('2026-12-26T05:30'),start);
 for(const v of ['2026-02-30T05:30','2026-12-26T25:00','2026-12-26T05:30Z'])assert.throws(()=>istMinuteToUtc(v));
 assert.deepEqual(normalizeDowntimeInterval(interval,60,now),interval);
 for(const p of [{assetReference:'name@example.com'},{endAt:start},{endAt:'2027-01-01T01:00:00.000Z'},{startAt:'2026-02-30T00:00:00.000Z'},{version:2},{wrong:true}])assert.throws(()=>normalizeDowntimeInterval({...interval,...p},60,now));
 assert.throws(()=>normalizeDowntimeInterval(interval,59,now));
 assert.deepEqual(validateFacilityEvent({...event,downtimeInterval:interval}).body.downtimeInterval,interval);
 assert.throws(()=>validateFacilityEvent({...event,category:'Inspection',downtimeInterval:interval}));
 assert.throws(()=>validateFacilityEvent({...event,breakdown:undefined,downtimeInterval:interval}));
 assert.equal(validateFacilityEvent(event).body.downtimeInterval,undefined);
});
test('overlapping and repeated manual intervals are unioned across and per asset, legacy durations not inferred',()=>{
 const rows=[{...event,downtimeInterval:interval},{...event,downtimeInterval:interval},
 {...event,downtimeInterval:{...interval,startAt:'2026-12-26T00:30:00.000Z',endAt:'2026-12-26T01:30:00.000Z'}},
 {...event,downtimeInterval:{...interval,assetReference:'BREWER-1',startAt:'2026-12-26T01:00:00.000Z',endAt:'2026-12-26T02:00:00.000Z'}},event];
 const summary=summarizeDowntime(rows,now);
 assert.equal(summary.anyRecordedMinutes,120);assert.equal(summary.missing,1);assert.equal(summary.intervalCount,4);
 assert.deepEqual(summary.assets.map(a=>[a.assetReference,a.unionMinutes]),[['BOILER-1',90],['BREWER-1',60]]);
 assert.equal(summarizeDowntime([event],now).anyRecordedMinutes,null);
 assert.equal(summarizeDowntime([],now).anyRecordedMinutes,null);
});
