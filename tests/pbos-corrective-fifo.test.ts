import test from 'node:test';
import assert from 'node:assert/strict';
import {consumeIngredientFIFO,getIngredientUnitCostFIFO,calculateRecipeCostBreakdown} from '../src/domain/pos/engines/fifoEngine.ts';
import type {PurchaseBatch,Recipe} from '../src/domain/pos/types/domain.ts';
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

test('reject duplicate or corrupt scoped lots and preserve other outlet lots with same ID',()=>{
 const a=batch('same',undefined); const other=batch('same',undefined,'other');
 assert.throws(()=>consumeIngredientFIFO([a,a],'b','i',1,'r'));
 assert.throws(()=>consumeIngredientFIFO([{...a,unitCostPaise:-1}],'b','i',1,'r'));
 assert.throws(()=>consumeIngredientFIFO([{...a,remainingQty:NaN}],'b','i',1,'r'));
 const result=consumeIngredientFIFO([a,other],'b','i',1,'r');
 assert.equal(result.updatedBatches[0].remainingQty,4);
 assert.equal(result.updatedBatches[1].remainingQty,5);
});

test('recipe costing rejects invalid yield, quantity and loss while allowing fractional quantities',()=>{
 const line={ingredientId:'i',qtyPerBatch:0.5,prepLossPercent:0,cookLossPercent:0};
 const recipe={yieldPortions:2,ingredients:[line],packagingCostPaise:0,energyAllocationPaise:0} as Recipe;
 const cost=(r:Recipe)=>calculateRecipeCostBreakdown(r,[batch('a',undefined)],'b',100);
 assert.equal(cost(recipe).ingredientCostPerPortionPaise,25);
 for(const yieldPortions of [0,-1,NaN,Infinity])assert.throws(()=>cost({...recipe,yieldPortions}));
 for(const qtyPerBatch of [0,-1,NaN,Infinity])assert.throws(()=>cost({...recipe,ingredients:[{...line,qtyPerBatch}]}));
 for(const prepLossPercent of [-1,100,NaN,Infinity])assert.throws(()=>cost({...recipe,ingredients:[{...line,prepLossPercent}]}));
});
