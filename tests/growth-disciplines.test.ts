import test from 'node:test';
import assert from 'node:assert/strict';
import { GROWTH_DISCIPLINES, growthReadiness } from '../src/config/growthDisciplines.ts';
test('growth catalog covers 19 unique disciplines and defers ASO',()=>{assert.equal(GROWTH_DISCIPLINES.length,19);assert.equal(new Set(GROWTH_DISCIPLINES.map(x=>x[0])).size,19);assert.ok(!GROWTH_DISCIPLINES.some(x=>String(x[0])==='ASO'));});
test('readiness distinguishes absent evidence from zero and uses weights',()=>{const e={source:'audit',observedAt:'2026-11-29T00:00:00Z',weight:1,passed:false};assert.equal(growthReadiness([]),null);assert.equal(growthReadiness([e]),0);assert.equal(growthReadiness([e,{...e,weight:3,passed:true}]),75);assert.throws(()=>growthReadiness([{...e,weight:-1}]));});
