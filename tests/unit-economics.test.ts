import {rangeFixture,missingFixture} from './fixtures/candidate-range';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {emptyScenario,moneyPaise,unitEconomics,scenarioMenu,validatedDemand,type Scenario} from '../src/lib/unitEconomics.ts';
import {loadExchangeSales} from '../src/lib/executivePosExchange.ts';
const item=(id:string,price:string,batchCost:string,units:string):Scenario=>({...emptyScenario(id),name:id,price,batchCost,yield:'10',packaging:'0',energy:'0',water:'0',other:'0',units});
test('explicit paise and complete costs required; no missing-to-zero conversion',()=>{
 assert.equal(moneyPaise(''),null);assert.equal(moneyPaise('1e2'),null);assert.equal(moneyPaise('-1'),null);assert.equal(moneyPaise('0.001'),null);assert.equal(moneyPaise('20.05'),2005);
 const a=item('tea','20','100','40');
 assert.deepEqual(unitEconomics(a),{price:2000,ingredient:1000,cost:1000,contribution:1000,marginPct:50,foodCostPct:50});
 assert.equal(unitEconomics({...a,packaging:''}),null);assert.equal(unitEconomics({...a,yield:'0'}),null);
 assert.equal(unitEconomics({...a,price:'0'}),null);
 assert.equal(unitEconomics({...a,price:'5'})?.contribution,-500);
});
test('scenario classifications, weighted contribution and break-even use same period and basket',()=>{
 const r=scenarioMenu([item('star','20','50','40'),item('horse','20','150','40'),item('puzzle','20','50','10'),item('dog','20','150','10')],'1000');
 assert.ok(r);
 assert.deepEqual(r.rows.map(x=>x.classification),['Star','Plowhorse','Puzzle','Dog']);
 assert.equal(r.totalUnits,100);assert.equal(r.weightedContribution,1000);assert.equal(r.totalContribution,100000);assert.equal(r.breakEvenUnits,100);
 assert.equal(scenarioMenu([item('a','20','50','0'),item('b','20','50','0')],'1000'),null);
 assert.equal(scenarioMenu([item('a','20','50','1'),item('a','20','50','1')],'1000'),null);
 assert.equal(scenarioMenu([item('a','20','50',''),item('b','20','50','1')],'1000'),null);
 assert.equal(scenarioMenu([item('a','20','300','1'),item('b','20','300','1')],'1000')?.breakEvenUnits,null);
});
test('gross product demand validates uniqueness, negative and missing cases',()=>{
 assert.equal(validatedDemand(undefined),null);assert.deepEqual(validatedDemand([]),[]);
 assert.equal(validatedDemand([{productId:'a',grossUnitsSold:-1}]),null);
 assert.equal(validatedDemand([{productId:'a',grossUnitsSold:1},{productId:'a',grossUnitsSold:2}]),null);
 assert.deepEqual(validatedDemand([{productId:'a',grossUnitsSold:2,unrelated:'discard'}]),[{productId:'a',grossUnitsSold:2}]);
});
test('candidate adapter includes gross item demand only for validated reported snapshot',async()=>{
 const day='2026-12-18';
 const reply={ok:true,day,state:'candidate',authoritative:false,revision:2,publishedAt:'2026-12-18T00:15:00Z',snapshot:{totals:{bills:2,netRevenuePaise:2000},productDemand:[{productId:'a',grossUnitsSold:3}]}};
 const load=await loadExchangeSales({getToken:async()=> 'test-token',days:[day],fetchImpl:async(url)=>new Response(JSON.stringify(rangeFixture(url,()=>reply)))});
 assert.equal(load.rows.length,1);
 assert.deepEqual(load.productDemandByDay,[{day,revision:2,publishedAt:reply.publishedAt,rows:[{productId:'a',grossUnitsSold:3}]}]);
 const missing=await loadExchangeSales({getToken:async()=> 'test-token',days:[day],fetchImpl:async(url)=>new Response(JSON.stringify(rangeFixture(url,missingFixture)))});
 assert.deepEqual(missing.missingDays,[day]);assert.deepEqual(missing.productDemandByDay,[]);
});

test('equal fractional-paise contributions remain Stars despite floating-point accumulation',()=>{
 const rows=[{...item('first','20','100','11'),yield:'30'},{...item('second','20','100','11'),yield:'30'}];
 const result=scenarioMenu(rows,'1000');
 assert.ok(result);
 assert.deepEqual(result.rows.map(r=>r.classification),['Star','Star']);
 const different=scenarioMenu([rows[0],{...rows[1],price:'19.99'}],'1000');
 assert.ok(different);
 assert.deepEqual(different.rows.map(r=>r.classification),['Star','Plowhorse']);
});
