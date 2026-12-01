import { requirePaise, roundRatio, safeInteger } from '../../../services/pbos-exact-money';

export interface ApprovedAssetSchedule {
  id:string; effectiveMonth:string; residualValuePaise:number; wdvRateBasisPoints:number|null;
  method:'SLM'|'WDV'; usefulLifeYears:number; approvedBy:string; approvedAt:string;
  rule:'ORIGINAL_ANNUAL_THEN_MONTHLY_HALF_UP_V1';
}
export function monthIndex(value:string) {
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(value))throw new Error('Invalid depreciation month');
  return Number(value.slice(0,4))*12+Number(value.slice(5))-1;
}
function monthKey(index:number) { return `${Math.floor(index/12).toString().padStart(4,'0')}-${(index%12+1).toString().padStart(2,'0')}`; }
/** Source annual-then-monthly rounding, integer paise; explicit residual and final-life true-up. */
export function quoteAssetDepreciation(asset:{id:string;purchaseDate:string;purchaseCostPaise:number;accumulatedDepreciationPaise:number;retiredAt?:string;depreciationPeriods?:string[];depreciationSchedule?:ApprovedAssetSchedule}) {
  const s=asset.depreciationSchedule;if(!s||asset.retiredAt)return null;
  const cost=requirePaise(asset.purchaseCostPaise);const accumulated=requirePaise(asset.accumulatedDepreciationPaise);const residual=requirePaise(s.residualValuePaise);
  if(accumulated>cost||residual>cost-accumulated||!Number.isInteger(s.usefulLifeYears)||s.usefulLifeYears<1||s.usefulLifeYears>100||s.rule!=='ORIGINAL_ANNUAL_THEN_MONTHLY_HALF_UP_V1')throw new Error('Asset schedule requires reconciliation');
  const start=monthIndex(s.effectiveMonth);const acquisition=monthIndex(asset.purchaseDate.slice(0,7));
  const end=acquisition+s.usefulLifeYears*12-1;
  if(start<acquisition||start>end)throw new Error('Asset schedule is outside useful life');
  const posted=(asset.depreciationPeriods||[]).map(monthIndex).filter(p=>p>=start).sort((a,b)=>a-b);
  if(posted.some((p,i)=>p!==start+i&&!(i===posted.length-1&&p===end)))throw new Error('Asset schedule has missing or duplicate periods');
  let next=posted.at(-1)===end?end+1:start+posted.length;const remaining=cost-accumulated-residual;
  if(next>end && remaining>0n)throw new Error('Completed asset schedule retains an unexplained depreciable balance');
  if(next>end||remaining===0n)return null;
  let annual:bigint;
  if(s.method==='SLM')annual=roundRatio(cost-residual,BigInt(s.usefulLifeYears));
  else if(s.method==='WDV'&&Number.isInteger(s.wdvRateBasisPoints)&&s.wdvRateBasisPoints!>=1&&s.wdvRateBasisPoints!<=10000)annual=roundRatio((cost-accumulated)*BigInt(s.wdvRateBasisPoints!),10000n);
  else throw new Error('Invalid approved depreciation method or rate');
  const normal=roundRatio(annual,12n);
  // If ordinary charges round to zero, the next nonzero charge is the approved final-life true-up.
  if(normal===0n)next=end;
  const amount=next===end?remaining:normal>remaining?remaining:normal;
  return {assetId:asset.id,period:monthKey(next),amountPaise:safeInteger(amount),finalPeriod:next===end,
    businessDate:monthKey(next)===asset.purchaseDate.slice(0,7)?asset.purchaseDate:`${monthKey(next)}-01`,scheduleId:s.id};
}
