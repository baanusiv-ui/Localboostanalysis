import assert from 'node:assert/strict';
import {test} from 'node:test';
import {emptyScenario,parseCostingDraft,recipeBatchCost,recordedCostPerServing,unitEconomics,manualBatchYield,scenarioSuggestedPricePaise} from '../src/lib/unitEconomics';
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


test('compatible units and fractional paise are accumulated exactly, with duplicates rejected',()=>{
 const powder={name:'Coffee powder',unit:'g' as const,purchaseUnit:'kg' as const,amount:'250',purchaseAmount:'1',purchaseCost:'100'};
 const water={name:'Water',unit:'ml' as const,purchaseUnit:'l' as const,amount:'1250',purchaseAmount:'20',purchaseCost:'20'};
 assert.equal(recipeBatchCost([powder,water]),2625);
 assert.equal(recipeBatchCost([{...powder,amount:'0.001',purchaseCost:'1'}]),1);
 assert.equal(recipeBatchCost([powder,{...powder,name:' coffee  powder '}]),null);
 assert.equal(recipeBatchCost([{...powder,purchaseUnit:'l'}]),null);
 assert.equal(recipeBatchCost([{...powder,purchaseCost:''}]),null);
 assert.equal(recipeBatchCost([{...powder,amount:'0'}]),null);
 // Three one-third-paise inputs total exactly one paise, not two.
 assert.equal(recipeBatchCost(['a','b','c'].map(name=>({name,unit:'g' as const,amount:'1',purchaseAmount:'3',purchaseCost:'0.01'}))),1);
});

test('manual coffee decoction yield allocates only prepared ingredient usage, no raw ingredient double counting',()=>{
 // User-provided batch/portion quantities, explicitly artificial test rates.
 const rawCost=recipeBatchCost([{name:'Coffee powder',unit:'g',amount:'250',purchaseUnit:'kg',purchaseAmount:'1',purchaseCost:'100'},{name:'Water',unit:'ml',amount:'1250',purchaseUnit:'l',purchaseAmount:'20',purchaseCost:'20'}]);
 const prepared=manualBatchYield(rawCost,'800','30','ml','ml');
 assert.deepEqual(prepared,{wholePortions:26,remainingOutput:20,allocatedPaise:99});
 assert.deepEqual(manualBatchYield(rawCost,'0.8','30','l','ml'),{wholePortions:26,remainingOutput:0.02,allocatedPaise:99});
 const serving=recipeBatchCost([{name:'Prepared decoction',unit:'ml',amount:'30',purchaseAmount:'30',purchaseCost:'0.99'},{name:'Milk',unit:'ml',amount:'70',purchaseUnit:'l',purchaseAmount:'1',purchaseCost:'60'},{name:'Sugar',unit:'g',amount:'5',purchaseUnit:'kg',purchaseAmount:'1',purchaseCost:'40'}]);
 assert.equal(serving,539);
 assert.equal(scenarioSuggestedPricePaise('5.39','1'),1617);
 for(const [output,usage] of [['0','30'],['800','0'],['800','801'],['','30']])assert.equal(manualBatchYield(rawCost,output,usage,'ml','ml'),null);
 assert.equal(manualBatchYield(null,'800','30','ml','ml'),null);
 assert.equal(manualBatchYield(rawCost,'800','30','ml','g'),null);
});

test('scenario ×3 is integer paise, requires explicit cost and positive yield, independent of entered price',()=>{
 assert.equal(scenarioSuggestedPricePaise('10.01','3'),1001);
 assert.equal(scenarioSuggestedPricePaise('10.01','4'),751);
 for(const [cost,yieldCount] of [['','2'],['0','2'],['-1','2'],['10','0'],['10','1.5'],['10','']])assert.equal(scenarioSuggestedPricePaise(cost,yieldCount),null);
});
