import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPerformancePrompt} from '../src/config/performancePatchPrompt.ts';
const r={strategy:'mobile' as const,score:72,observedAt:'2026-11-30T00:00:00Z',url:'https://example.com/'};
test('prompt requires measured performance and preserves lab provenance',()=>{assert.equal(buildPerformancePrompt([]),'');assert.equal(buildPerformancePrompt([{...r,score:null}]),'');const p=buildPerformancePrompt([r]);assert.ok(p.includes('"score":72'));assert.ok(p.includes('not field Core Web Vitals'));assert.ok(p.includes('Do not deploy'));});
