import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateCandidateEconomics} from '../src/lib/candidateEconomics.ts';
const demand=[{productId:'tea',grossUnitsSold:2}];
const economics={items:[{productId:'tea',grossUnitsSold:2,postedLineTotalPaise:4000,costedUnits:0,recordedFifoCostPaise:null}],bomReadiness:[{productId:'tea',approvedRecipeCount:1,unverifiedIngredientCount:2,recipeYieldPortions:1}]};
test('optional item economics keeps missing data and incomplete FIFO cost null',()=>{
 assert.equal(validateCandidateEconomics(undefined,demand,4000),null);
 assert.deepEqual(validateCandidateEconomics(economics,demand,4000),economics);
 assert.throws(()=>validateCandidateEconomics(economics,demand,3999));
 assert.throws(()=>validateCandidateEconomics({...economics,items:[{...economics.items[0],recordedFifoCostPaise:0}]},demand,4000));
 assert.throws(()=>validateCandidateEconomics({...economics,items:[{...economics.items[0],grossUnitsSold:3}]},demand,4000));
 assert.throws(()=>validateCandidateEconomics({...economics,items:[{...economics.items[0],customerPhone:'fixture'}]},demand,4000));
 assert.throws(()=>validateCandidateEconomics({...economics,bomReadiness:[{...economics.bomReadiness[0],approvedRecipeCount:2}]},demand,4000));
 assert.deepEqual(validateCandidateEconomics({...economics,items:[{...economics.items[0],costedUnits:2,recordedFifoCostPaise:1000}]},demand,4000)?.items[0].recordedFifoCostPaise,1000);
});
