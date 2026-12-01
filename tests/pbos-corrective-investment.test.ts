import test from 'node:test';
import assert from 'node:assert/strict';
import {postedCapitalMetrics} from '../src/services/pbos-ledger-service.ts';
test('posted capital ratios use outstanding balances and profit after interest',()=>{
 const m=postedCapitalMetrics(80000n,20000n,10000n);
 assert.equal(m.roiPercent,10);assert.equal(m.roePercent,12.5);assert.equal(m.debtToEquity,0.25);
 assert.equal(postedCapitalMetrics(80000n,20000n,-10000n).roePercent,-12.5);
 assert.equal(postedCapitalMetrics(0n,20000n,10000n).roePercent,null);
 assert.equal(postedCapitalMetrics(80000n,20000n,null).roiPercent,null);
});
