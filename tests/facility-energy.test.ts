import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeMeterObservation,summarizeMeterReadings} from '../src/services/facility-energy.mjs';
import {validateFacilityEvent} from '../src/services/candidate-facilities-router.mjs';
const now=Date.parse('2026-12-27T10:00:00Z');
const m={version:1,meterReference:'MAIN-1',counterCycle:'CYCLE-1',observedAt:'2026-12-26T00:00:00.000Z'};
const event={eventId:'10000000-0000-4000-8000-000000000001',kind:'equipment',category:'Energy reading',title:'Meter',zone:'Kitchen',status:'PASS',dueDate:null,notes:'',kwh:10};
const reading=(kwh:number,observedAt:string,counterCycle='CYCLE-1')=>({...event,kwh,meterObservation:{...m,observedAt,counterCycle}});
test('explicit cumulative meter observations preserve zero and reject invalid, future and cross-kind readings',()=>{
 assert.deepEqual(normalizeMeterObservation(m,0,now),m);
 for(const v of [{...m,meterReference:'a/b'},{...m,counterCycle:''},{...m,observedAt:'2026-02-30T00:00:00.000Z'},{...m,observedAt:'2027-01-01T00:00:00.000Z'},{...m,extra:true}])assert.throws(()=>normalizeMeterObservation(v,10,now));
 assert.throws(()=>normalizeMeterObservation(m,-1,now));
 assert.deepEqual(validateFacilityEvent({...event,meterObservation:m}).body.meterObservation,m);
 assert.throws(()=>validateFacilityEvent({...event,category:'Inspection',meterObservation:m}));
 assert.equal(validateFacilityEvent(event).body.meterObservation,undefined);
});
test('cumulative observations only compute distinct same-cycle deltas, do not infer reset/legacy consumption',()=>{
 const start=reading(10,'2026-12-26T00:00:00.000Z'),end=reading(12,'2026-12-26T01:00:00.000Z');
 const reset=reading(1,'2026-12-26T02:00:00.000Z','CYCLE-2');
 const s=summarizeMeterReadings([end,start,start,reset,event],now);
 assert.equal(s.legacyCount,1);assert.equal(s.series[0].consumptionKwh,2);assert.equal(s.series[0].observations,2);
 assert.equal(s.series[1].consumptionKwh,null);
 assert.equal(summarizeMeterReadings([start,{...end,kwh:9}],now).series[0].state,'reset_or_error');
 assert.equal(summarizeMeterReadings([start,end,{...end,kwh:20}],now).series[0].state,'conflicting');
 assert.equal(summarizeMeterReadings([start,{...end,kwh:10}],now).series[0].consumptionKwh,0);
});
