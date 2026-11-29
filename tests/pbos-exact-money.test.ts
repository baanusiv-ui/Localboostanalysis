import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateExactGst, calculateBatchCostPaise, calculateConsumptionValue, quantityToScaled, rupeesToPaise, sumPaise, splitGstPaise } from '../src/services/pbos-exact-money.ts';
for (const amount of [10100,3333,100,101,1]) for (const rate of [5,18]) for (const inclusive of [true,false]) {
  test(`GST ${amount} ${rate} inclusive=${inclusive}`, () => {
    const r = calculateExactGst(amount,rate,inclusive);
    assert.equal(r.cgstPaise+r.sgstPaise,r.totalTaxPaise);
    assert.equal(r.taxablePaise+r.totalTaxPaise,r.grossPaise);
    assert.equal(inclusive?r.grossPaise:r.taxablePaise,amount);
    assert.ok(Object.values(r).every(Number.isSafeInteger));
  });
}
test('Odd GST split',()=>assert.deepEqual(splitGstPaise(5),{totalTaxPaise:5,cgstPaise:2,sgstPaise:3}));
test('Exact decimals and batch cost',()=>{assert.equal(rupeesToPaise('33.33'),3333);assert.equal(calculateBatchCostPaise('0.035','700.00'),2450);assert.throws(()=>rupeesToPaise('1.001'));});
test('Exact settlement sum and overflow',()=>{assert.equal(sumPaise([3333,10100,100]),13406+127);assert.throws(()=>sumPaise([1.5]));assert.throws(()=>sumPaise([Number.MAX_SAFE_INTEGER,1]));});
test('Repeated consumption conserves batch value',()=>{const original=quantityToScaled(3),one=quantityToScaled(1);let remaining=original;const costs:number[]=[];for(let i=0;i<3;i++){costs.push(calculateConsumptionValue({originalQuantityScaled:original,beforeQuantityScaled:remaining,consumedQuantityScaled:one,originalValuePaise:100}));remaining-=one;}assert.equal(sumPaise(costs),100);assert.throws(()=>calculateConsumptionValue({originalQuantityScaled:original,beforeQuantityScaled:one,consumedQuantityScaled:original,originalValuePaise:100}));});
