import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validatePosSalesCandidate,validatePosInventoryCandidate} from '../src/services/pos-candidate-aggregate-contract.ts';
const day='2026-12-20';
const common={outletId:'valayapatty-namakkal',day,status:'candidate_reconciled',authoritative:false};
const sales={...common,currency:'INR',monetaryUnit:'integer_paise',timezone:'Asia/Kolkata',totals:{bills:1,refundEvents:1,subtotalPaise:2000,discountPaise:0,grossCollectedPaise:2100,refundPaise:1050,netCollectionsPaise:1050,netTaxPaise:50,netRevenuePaise:1000}};
const inventory={...common,coverage:'raw_ingredient_stock_only',snapshotKind:'current_balances_with_eligibility_day',historicalBalanceVerified:false,movementReconciliationVerified:false,rows:[{ingredientId:'coffee',unit:'g',eligibleQuantity:12.5}]};
test('accepts exact candidate aggregate without granting authority',()=>{
 assert.deepEqual(validatePosSalesCandidate(sales,day),sales);
 assert.deepEqual(validatePosInventoryCandidate(inventory,day),inventory);
});
test('accepts legitimate negative net revenue on refund-only business day',()=>{
 const totals={bills:0,refundEvents:1,subtotalPaise:0,discountPaise:0,grossCollectedPaise:0,refundPaise:1050,netCollectionsPaise:-1050,netTaxPaise:-50,netRevenuePaise:-1000};
 assert.deepEqual(validatePosSalesCandidate({...sales,totals},day).totals,totals);
});
test('rejects unsafe or inconsistent totals and extra fields',()=>{
 for(const totals of [{...sales.totals,netRevenuePaise:1},{...sales.totals,netCollectionsPaise:0},{...sales.totals,bills:0},{...sales.totals,refundEvents:0},{...sales.totals,netRevenuePaise:Number.MAX_SAFE_INTEGER+1},{...sales.totals,customerPhone:'fixture'}]){
  assert.throws(()=>validatePosSalesCandidate({...sales,totals},day));
 }
 assert.throws(()=>validatePosSalesCandidate({...sales,authoritative:true},day));
 assert.throws(()=>validatePosSalesCandidate(sales,'2026-12-21'));
 assert.throws(()=>validatePosSalesCandidate({...sales,outletId:'other'},day));
});
test('rejects duplicate inventory, bad unit or precision and unsupported coverage',()=>{
 for(const rows of [[...inventory.rows,...inventory.rows],[{...inventory.rows[0],unit:'unknown'}],[{...inventory.rows[0],eligibleQuantity:0.0000001}],[{...inventory.rows[0],eligibleQuantity:-1}],[{...inventory.rows[0],unitCostPaise:10}]]){
  assert.throws(()=>validatePosInventoryCandidate({...inventory,rows},day));
 }
 assert.throws(()=>validatePosInventoryCandidate({...inventory,historicalBalanceVerified:true},day));
 assert.throws(()=>validatePosInventoryCandidate({...inventory,coverage:'sellable_menu'},day));
});
