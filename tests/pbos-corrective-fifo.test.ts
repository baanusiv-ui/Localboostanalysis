import test from 'node:test';
import assert from 'node:assert/strict';
import {consumeIngredientFIFO,getIngredientUnitCostFIFO} from '../src/domain/pos/engines/fifoEngine.ts';
import type {PurchaseBatch} from '../src/domain/pos/types/domain.ts';
const batch=(id:string,expiryDate:string|undefined,branchId='b')=>({id,expiryDate,branchId,ingredientId:'i',remainingQty:5,unitCostPaise:100,receivedAt:'2026-01-01T00:00:00Z'} as PurchaseBatch);
test('FEFO puts valid expiry first and allocation IDs are stable',()=>{
 const batches=[batch('a',undefined),batch('b','2026-12-01'),batch('c','2026-11-01')];
 const run=()=>consumeIngredientFIFO(batches,'b','i',0.5,'sale-1',true);
 assert.equal(run().allocations[0].batchId,'c');
 assert.equal(run().allocations[0].id,run().allocations[0].id);
 assert.equal(run().allocations[0].qtyUsed,0.5);
});
test('reject invalid quantities and isolate historical cost',()=>{
 for(const q of [0,-1,NaN,Infinity])assert.throws(()=>consumeIngredientFIFO([],'b','i',q,'r'));
 assert.equal(getIngredientUnitCostFIFO([batch('x',undefined,'other')],'b','i'),0);
});
