import { describe, it, expect } from 'vitest';
import { quoteAssetDepreciation } from '../src/domain/pos/utils/assetDepreciation';
const asset = {id:'asset',purchaseDate:'2026-01-01',purchaseCostPaise:12000,accumulatedDepreciationPaise:1000,depreciationPeriods:['2026-12'],depreciationSchedule:{id:'schedule',effectiveMonth:'2026-01',residualValuePaise:0,wdvRateBasisPoints:null,method:'SLM' as const,usefulLifeYears:1,approvedBy:'owner',approvedAt:'2026-01-01',rule:'ORIGINAL_ANNUAL_THEN_MONTHLY_HALF_UP_V1' as const}};
describe('R8 completed depreciation reconciliation',()=>{
 it('rejects a completed schedule with remaining depreciable value',()=>expect(()=>quoteAssetDepreciation(asset)).toThrow('unexplained depreciable balance'));
 it('accepts fully depreciated final period',()=>expect(quoteAssetDepreciation({...asset,accumulatedDepreciationPaise:12000})).toBeNull());
});
