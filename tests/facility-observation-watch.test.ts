import {test} from 'node:test';
import assert from 'node:assert/strict';
import {facilityReviewQueue} from '../src/services/facility-observation-watch.mjs';
const now=Date.parse('2026-12-27T01:00:00Z');
const row={eventId:'a',title:'Owner observation',category:'Opening checklist',status:'OPEN',dueDate:'2026-12-26',recordedAt:'2026-12-26T01:00:00Z'};
test('recorded prompts dedupe event IDs, date in IST, no inference from closed or future open',()=>{
 const r=facilityReviewQueue([row,row,{...row,eventId:'b',dueDate:'2026-12-27'},{...row,eventId:'c',status:'FAIL',dueDate:null},{...row,eventId:'d',dueDate:'2026-12-28'},{...row,eventId:'e',status:'COMPLETED'}],now);
 assert.equal(r.asOf,'2026-12-27');assert.deepEqual(r.items.map(x=>[x.eventId,x.urgency]),[['a','overdue'],['b','due_today'],['c','failed_observation']]);
 assert.equal(facilityReviewQueue([],now).items.length,0);
});
