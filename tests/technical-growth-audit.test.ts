import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeTechnicalAudit} from '../src/config/technicalGrowthAudit.ts';
const o={check:'HTTPS',status:'pass',source:'audit',observedAt:'2026-11-30T00:00:00Z'} as const;
test('missing technical evidence remains unknown',()=>{const r=summarizeTechnicalAudit([]);assert.equal(r.score,null);assert.equal(r.measured,0);assert.equal(r.total,10);});
test('measured score is distinct from coverage',()=>{const r=summarizeTechnicalAudit([o]);assert.equal(r.score,100);assert.equal(r.measured,1);assert.equal(r.checks.filter(c=>c.status==='unknown').length,9);});
test('duplicate and invalid evidence rejected',()=>{assert.throws(()=>summarizeTechnicalAudit([o,o]));assert.throws(()=>summarizeTechnicalAudit([{...o,source:''}]));});
