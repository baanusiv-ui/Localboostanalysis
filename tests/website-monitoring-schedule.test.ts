import test from 'node:test';
import assert from 'node:assert/strict';
import {dueWebsiteJobs,performanceDeterioration} from '../src/config/websiteMonitoringSchedule.ts';
test('IST Monday schedule is disabled by default and filters completed jobs',()=>{
 const now=new Date('2026-11-30T00:30:00Z');
 assert.deepEqual(dueWebsiteJobs(now,new Set()),[]);
 assert.deepEqual(dueWebsiteJobs(now,new Set(),true).map(j=>j.id),['availability','pagespeed']);
 assert.deepEqual(dueWebsiteJobs(now,new Set(['2026-11-30:availability']),true).map(j=>j.id),['pagespeed']);
});
test('deterioration requires valid comparable scores',()=>{assert.equal(performanceDeterioration(null,50),null);assert.equal(performanceDeterioration(90,80)?.alert,true);assert.equal(performanceDeterioration(90,85)?.alert,false);});
