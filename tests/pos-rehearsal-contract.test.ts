import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parsePosRehearsalSnapshot} from '../src/services/pos-rehearsal-contract.ts';
import {posRehearsalFixture as fixture} from './fixtures/pos-rehearsal-snapshot.ts';
const parse=(x:unknown)=>parsePosRehearsalSnapshot(x,fixture.day);
test('accepts synthetic POS projection without authorizing production',()=>{
 const r=parse(fixture);
 assert.equal(r.totals.netRevenuePaise,1800);assert.equal(r.productDemand[0].grossUnitsSold,2);assert.equal(r.inventory[0].eligibleQuantity,80);assert.equal(r.dailyMovements[0].quantityDelta,-20);
 assert.equal(r.authoritative,false);assert.equal(r.recordsImported,false);assert.equal(r.productionExportAllowed,false);
});
test('rejects foreign outlet, wrong day, missing blockers and authority claims',()=>{
 for(const patch of [{outletId:'other'},{day:'2026-12-11'},{authoritative:true},{productionExportAllowed:true},{blockers:[]}])assert.throws(()=>parse({...fixture,...patch}));
 assert.throws(()=>parsePosRehearsalSnapshot(fixture,'2026-02-30'));
});
test('rejects unexpected fields, duplicate rows, unsafe amounts and incorrect money arithmetic',()=>{
 assert.throws(()=>parse({...fixture,customerPhone:'synthetic'}));
 assert.throws(()=>parse({...fixture,sales:{...fixture.sales,productDemand:[...fixture.sales.productDemand,...fixture.sales.productDemand]}}));
 assert.throws(()=>parse({...fixture,sales:{...fixture.sales,totals:{...fixture.sales.totals,netRevenuePaise:1}}}));
 assert.throws(()=>parse({...fixture,sales:{...fixture.sales,totals:{...fixture.sales.totals,grossCollectedPaise:Number.MAX_SAFE_INTEGER+1}}}));
});
test('rejects historical stock claims, unsupported units and wrong movement direction',()=>{
 for(const inventory of [{...fixture.inventory,historicalBalanceVerified:true},{...fixture.inventory,rows:[{ingredientId:'i',unit:'unknown',eligibleQuantity:80}]},{...fixture.inventory,dailyMovements:[{...fixture.inventory.dailyMovements[0],quantityDelta:20}]}])assert.throws(()=>parse({...fixture,inventory}));
});
test('allows refund-only days with signed net values rather than inventing sales',()=>{
 const r=parse({...fixture,sales:{...fixture.sales,productDemand:[],totals:{bills:0,refundEvents:1,subtotalPaise:0,discountPaise:0,grossCollectedPaise:0,refundPaise:105,netCollectionsPaise:-105,netTaxPaise:-5,netRevenuePaise:-100}}});
 assert.equal(r.totals.netRevenuePaise,-100);
});

test('preserves established financial event coverage and amount invariants',()=>{
 const t=fixture.sales.totals;
 for(const patch of [
  {subtotalPaise:999999},
  {bills:1001},
  {refundEvents:1001},
  {refundPaise:100,netCollectionsPaise:1790,netRevenuePaise:1700}
 ])assert.throws(()=>parse({...fixture,sales:{...fixture.sales,totals:{...t,...patch}}}));
 assert.throws(()=>parse({...fixture,sales:{...fixture.sales,productDemand:[],totals:{...t,bills:0}}}));
});
