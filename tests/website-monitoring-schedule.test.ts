import test from 'node:test';
import assert from 'node:assert/strict';
import {dueWebsiteMonitorJobs,performanceDeterioration} from '../src/config/websiteMonitoringSchedule.ts';
test('IST schedule uses stable daily keys and Monday thresholds',()=>{assert.deepEqual(dueWebsiteMonitorJobs(new Date('2026-11-30T00:00:00Z')),[{job:'availability',key:'2026-11-30:availability'}]);assert.equal(dueWebsiteMonitorJobs(new Date('2026-11-30T01:30:00Z')).length,3);assert.equal(dueWebsiteMonitorJobs(new Date('2026-12-01T01:30:00Z')).length,1);});
test('deterioration requires two valid comparable scores',()=>{assert.equal(performanceDeterioration(90,80),true);assert.equal(performanceDeterioration(90,81),false);assert.equal(performanceDeterioration(null,0),false);});
