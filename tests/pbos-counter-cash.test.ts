import test from 'node:test';
import assert from 'node:assert/strict';
import {counterCashPayment,parseCounterRupees} from '../src/domain/pos/utils/counterCash.ts';
test('cash change never enters applied tenders',()=>{
 assert.deepEqual(counterCashPayment(15000,10000,10000),{splits:[{method:'CASH',amountPaise:5000},{method:'UPI',amountPaise:10000}],changePaise:5000});
 assert.equal(counterCashPayment(15000,0,20000).changePaise,5000);
 for(const args of [[15000,16000,0],[15000,15000,100],[15000,10000,4999]])assert.throws(()=>counterCashPayment(args[0],args[1],args[2]));
 assert.equal(parseCounterRupees('150.05'),15005);
 for(const v of ['-1','1.001','1e3','NaN'])assert.throws(()=>parseCounterRupees(v));
});
