import test from 'node:test';
import assert from 'node:assert/strict';
import { TECHNICAL_AUDIT_CHECKS } from '../src/config/technicalGrowthAudit.ts';
test('technical audit catalog covers eight unique checks with evidence and actions',()=>{assert.equal(TECHNICAL_AUDIT_CHECKS.length,8);assert.equal(new Set(TECHNICAL_AUDIT_CHECKS.map(x=>x.id)).size,8);for(const check of TECHNICAL_AUDIT_CHECKS){assert.ok(check.evidence.trim());assert.ok(check.action.trim());assert.ok(!('score' in check));}});
