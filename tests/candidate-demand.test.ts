import test from 'node:test';
import assert from 'node:assert/strict';
import {candidateDemand} from '../src/lib/candidateDemand.ts';
import type {ExchangeLoad} from '../src/lib/executivePosExchange.ts';
const now = Date.parse('2026-12-26T12:00:00Z');
const base: ExchangeLoad = {rows: [], missingDays: [], failedDays: [], disabled: false};
test('ranks only selected-period valid gross demand with latest revision and coverage', () => {
 const day = (date:string, revision:number, grossUnitsSold:number) => ({day:date,revision,publishedAt:'2026-12-26T10:00:00Z',rows:[{productId:'hot_ginger',grossUnitsSold}]});
 const result = candidateDemand({...base,productDemandByDay:[day('2026-12-25',1,1),day('2026-12-25',2,3),day('2026-12-26',1,100)]},'yesterday',now);
 assert.equal(result.reportedDays,1);
 assert.deepEqual(result.ranked,[{productId:'hot_ginger',grossUnitsSold:3}]);
});
test('missing and disabled data cannot imply zero demand', () => {
 assert.equal(candidateDemand(base,'7d',now).ranked,null);
 assert.equal(candidateDemand({...base,disabled:true},'today',now).ranked,null);
});
test('duplicate latest revision cannot become authoritative by input order',()=>{
 const day={day:'2026-12-25',revision:2,publishedAt:'2026-12-26T10:00:00Z',rows:[{productId:'tea',grossUnitsSold:3}]};
 const data=[day,{...day,revision:1},{...day,rows:[{productId:'tea',grossUnitsSold:4}]}];
 for(const productDemandByDay of [data,[...data].reverse()]){
  assert.equal(candidateDemand({...base,productDemandByDay},'yesterday',now).ranked,null);
 }
});
