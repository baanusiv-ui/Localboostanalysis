import assert from 'node:assert/strict';
import {test} from 'node:test';
import {emptyScenario,parseCostingDraft,recipeBatchCost,recordedCostPerServing,unitEconomics} from '../src/lib/unitEconomics';
test('ingredient costing uses matched base units, positive amounts and verified entered rates',()=>{
 const line={name:'Tea powder',unit:'g' as const,amount:'10',purchaseAmount:'1000',purchaseCost:'400'};
 assert.equal(recipeBatchCost([line]),400);
 assert.equal(recipeBatchCost([line,{name:'Milk',unit:'ml',amount:'100',purchaseAmount:'1000',purchaseCost:'65'}]),1050);
 for(const bad of [{...line,amount:''},{...line,purchaseAmount:'0'},{...line,purchaseCost:'-1'},{...line,name:''}])assert.equal(recipeBatchCost([bad]),null);
 assert.equal(recipeBatchCost([]),null);
 const item={...emptyScenario('1'),name:'Tea',price:'20',batchCost:'10.50',yield:'2',packaging:'1',energy:'0.50',water:'0.25',other:'0'};
 assert.equal(unitEconomics(item)?.ingredient,525);
 assert.equal(unitEconomics(item)?.foodCostPct,26.25);
});
test('historical FIFO averages withheld for incomplete cost coverage',()=>{
 assert.equal(recordedCostPerServing(4,4,1200),300);
 assert.equal(recordedCostPerServing(4,3,1200),null);
 assert.equal(recordedCostPerServing(4,4,null),null);
 assert.equal(recordedCostPerServing(0,0,0),null);
 assert.equal(recordedCostPerServing(1,1,0),0);
});
test('portable costing plans validate schema and reject untrusted extra fields',()=>{
 const row={...emptyScenario('7'),name:'Tea',price:'20'};
 const raw={version:1,rows:[row],fixed:'',target:'30'};
 assert.deepEqual(parseCostingDraft(raw),{...raw,rows:[{...row,id:'1'}]});
 for(const invalid of [{...raw,version:2},{...raw,rows:[row,row]},{...raw,rows:[{...row,secret:'bad'}]},{...raw,rows:[{...row,price:20}]},{...raw,rows:[]}])assert.throws(()=>parseCostingDraft(invalid));
});
