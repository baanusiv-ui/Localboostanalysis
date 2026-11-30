import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeTechnicalAudit, TECHNICAL_AUDIT_CHECKS } from '../src/config/technicalGrowthAudit.ts';
const base={source:'audit report',observedAt:'2026-11-30T00:00:00Z',url:'https://example.com',passed:true};
test('partial audit coverage never produces overall score',()=>{assert.equal(summarizeTechnicalAudit([]).score,null);const r=summarizeTechnicalAudit([{...base,check:'metadata'}]);assert.equal(r.measured,1);assert.equal(r.score,null);});
test('complete evidence yields score; duplicate and invalid evidence do not inflate coverage',()=>{const evidence=TECHNICAL_AUDIT_CHECKS.map(c=>({...base,check:c.id}));assert.equal(summarizeTechnicalAudit(evidence).score,100);assert.equal(summarizeTechnicalAudit([...evidence,{...base,check:'metadata',observedAt:'2026-12-01T00:00:00Z',passed:false}]).score,88);assert.equal(summarizeTechnicalAudit([{...base,check:'metadata',observedAt:'invalid'}]).measured,0);});
