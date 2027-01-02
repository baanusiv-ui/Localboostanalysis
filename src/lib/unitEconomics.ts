// Browser-safe advisory calculations. All prices/costs in integer paise;
// no operational writes, no assumed costs, no implied POS authority.
export type Scenario = { id: string; name: string; price: string; batchCost: string; yield: string; packaging: string; energy: string; water: string; other: string; units: string };
export const emptyScenario = (id: string): Scenario => ({id,name:'',price:'',batchCost:'',yield:'',packaging:'',energy:'',water:'',other:'',units:''});
export function moneyPaise(value:string):number|null {
 if(!/^\d+(\.\d{1,2})?$/.test(value.trim()))return null;
 const [whole,fraction='']=value.trim().split('.');
 const n=Number(whole)*100+Number(fraction.padEnd(2,'0'));
 return Number.isSafeInteger(n)&&n<=100000000000?n:null;
}
export function quantity(value:string):number|null {
 if(!/^\d+$/.test(value.trim()))return null;
 const n=Number(value);
 return Number.isSafeInteger(n)&&n<=10000000?n:null;
}
export function unitEconomics(s:Scenario) {
 const price=moneyPaise(s.price),batch=moneyPaise(s.batchCost),portions=quantity(s.yield);
 const extras=[s.packaging,s.energy,s.water,s.other].map(moneyPaise);
 if(price===null||price<=0||batch===null||portions===null||portions<1||extras.some(x=>x===null))return null;
 const ingredient=batch/portions;
 const cost=ingredient+extras.reduce<number>((a,b)=>a+(b??0),0);
 const contribution=price-cost;
 return {price,ingredient,cost,contribution,marginPct:100*contribution/price,foodCostPct:100*ingredient/price};
}
export function scenarioMenu(rows:Scenario[],fixedCost:string) {
 const names=new Set<string>();const ids=new Set<string>();
 const valid=rows.map(r=>({id:r.id,name:r.name.trim(),units:quantity(r.units),economics:unitEconomics(r)}));
 if(valid.length<2||valid.some(r=>{const key=r.name.toLowerCase();if(!key||names.has(key)||ids.has(r.id)||r.units===null||!r.economics)return true;names.add(key);ids.add(r.id);return false;}))return null;
 const totalUnits=valid.reduce((a,b)=>a+b.units!,0);
 if(totalUnits<=0)return null;
 const totalContribution=valid.reduce((a,b)=>a+b.units!*b.economics!.contribution,0);
 const weightedContribution=totalContribution/totalUnits;
 // Division by batch yield can introduce fractional paise. Bound accumulated
 // IEEE-754 rounding error relative to the largest monetary input.
 const comparisonTolerance=Number.EPSILON*(valid.length+4)*Math.max(1,...valid.map(r=>Math.max(r.economics!.price,r.economics!.cost,Math.abs(r.economics!.contribution))));
 const popularityThreshold=0.7/valid.length;
 const fixed=moneyPaise(fixedCost);
 const results=valid.map(r=>{
  const popularity=r.units!/totalUnits;
  const highDemand=popularity>=popularityThreshold;
  const highMargin=r.economics!.contribution>=weightedContribution-comparisonTolerance;
  const classification:'Star'|'Plowhorse'|'Puzzle'|'Dog'=highDemand?(highMargin?'Star':'Plowhorse'):(highMargin?'Puzzle':'Dog');
  return {...r,popularity,classification};
 });
 return {rows:results,totalUnits,totalContribution,weightedContribution,popularityThreshold,
 breakEvenUnits:fixed!==null&&weightedContribution>0?Math.ceil(fixed/weightedContribution):null};
}
export type DemandRow={productId:string;grossUnitsSold:number};
export function validatedDemand(value:unknown):DemandRow[]|null {
 if(!Array.isArray(value)||value.length>10000)return null;
 const seen=new Set<string>();const out:DemandRow[]=[];
 for(const item of value){
  if(!item||typeof item.productId!=='string'||!item.productId.trim()||item.productId.length>200||seen.has(item.productId)||!Number.isSafeInteger(item.grossUnitsSold)||item.grossUnitsSold<0)return null;
  seen.add(item.productId);out.push({productId:item.productId,grossUnitsSold:item.grossUnitsSold});
 }
 return out;
}

// Historical average is valid only for fully costed reported units; it is not the current recipe price.
export function recordedCostPerServing(units:number,costed:number,fifoPaise:number|null):number|null {
 return Number.isSafeInteger(units)&&units>0&&units===costed&&fifoPaise!==null&&Number.isSafeInteger(fifoPaise)&&fifoPaise>=0?fifoPaise/units:null;
}

/** Phase 2 automatic product-level economics from POS ItemEconomics projection.
 * Preserves approved selling price (read-only derived average posted unit price);
 * computes exact food-cost x3 suggested selling price and break-even units.
 * Fails closed (null) whenever FIFO costing coverage is incomplete.
 */
export function recordedProductEconomics(
 item:{productId:string;grossUnitsSold:number;postedLineTotalPaise:number;costedUnits:number;recordedFifoCostPaise:number|null},
 fixedCostPaise:number|null=null
){
 const validUnits=Number.isSafeInteger(item.grossUnitsSold)&&item.grossUnitsSold>0;
 const validTotal=Number.isSafeInteger(item.postedLineTotalPaise)&&item.postedLineTotalPaise>=0;
 const avgSellingPricePaise=validUnits&&validTotal?item.postedLineTotalPaise/item.grossUnitsSold:null;
 const fifoCostPerUnitPaise=recordedCostPerServing(item.grossUnitsSold,item.costedUnits,item.recordedFifoCostPaise);
 const suggestedPricePaise=fifoCostPerUnitPaise!==null&&fifoCostPerUnitPaise>0?Math.ceil(fifoCostPerUnitPaise*3):null;
 const contributionPerUnitPaise=avgSellingPricePaise!==null&&fifoCostPerUnitPaise!==null?avgSellingPricePaise-fifoCostPerUnitPaise:null;
 const foodCostPct=avgSellingPricePaise!==null&&avgSellingPricePaise>0&&fifoCostPerUnitPaise!==null?100*fifoCostPerUnitPaise/avgSellingPricePaise:null;
 const breakEvenUnits=
  fixedCostPaise!==null&&Number.isSafeInteger(fixedCostPaise)&&fixedCostPaise>=0&&contributionPerUnitPaise!==null&&contributionPerUnitPaise>0
   ?Math.ceil(fixedCostPaise/contributionPerUnitPaise)
   :null;
 return {productId:item.productId,avgSellingPricePaise,fifoCostPerUnitPaise,suggestedPricePaise,contributionPerUnitPaise,foodCostPct,breakEvenUnits};
}

/** Phase 2 recipe-vs-FIFO variance, full variable cost, and refund-adjusted break-even.
 * Never fabricates missing variable overheads or selling prices; preserves food-cost x3 rule.
 */
export function calculateRecipeVarianceAndBreakEven(input: {
  recipeCostPerUnitPaise: number | null;
  fifoCostPerUnitPaise: number | null;
  packagingPaise: number | null;
  energyPaise: number | null;
  waterPaise: number | null;
  otherVariablePaise: number | null;
  refundAdjustedNetRevenuePaise: number | null;
  refundAdjustedUnits: number | null;
  fixedCostPaise: number | null;
}) {
  const nonNegInt = (v: number | null): v is number =>
    v !== null && Number.isFinite(v) && v >= 0;
  const { recipeCostPerUnitPaise: recipe, fifoCostPerUnitPaise: fifo } = input;
  const costVariancePaise =
    nonNegInt(recipe) && nonNegInt(fifo) ? fifo - recipe : null;
  const costVariancePct =
    costVariancePaise !== null && nonNegInt(recipe) && recipe > 0
      ? (costVariancePaise / recipe) * 100
      : null;

  const overheads = [input.packagingPaise, input.energyPaise, input.waterPaise, input.otherVariablePaise];
  const variableOverheadPaise = overheads.every(nonNegInt)
    ? overheads.reduce<number>((sum, n) => sum + (n ?? 0), 0)
    : null;
  const baseFoodCost = nonNegInt(fifo) ? fifo : nonNegInt(recipe) ? recipe : null;
  const fullVariableCostPerUnitPaise =
    baseFoodCost !== null && variableOverheadPaise !== null
      ? baseFoodCost + variableOverheadPaise
      : null;
  const suggestedPricePaise =
    baseFoodCost !== null && baseFoodCost > 0 ? Math.ceil(baseFoodCost * 3) : null;

  const avgNetPricePaise =
    nonNegInt(input.refundAdjustedNetRevenuePaise) &&
    nonNegInt(input.refundAdjustedUnits) &&
    input.refundAdjustedUnits > 0
      ? input.refundAdjustedNetRevenuePaise / input.refundAdjustedUnits
      : null;
  const refundAdjustedContributionPerUnitPaise =
    avgNetPricePaise !== null && fullVariableCostPerUnitPaise !== null
      ? avgNetPricePaise - fullVariableCostPerUnitPaise
      : null;
  const breakEvenUnits =
    nonNegInt(input.fixedCostPaise) &&
    refundAdjustedContributionPerUnitPaise !== null &&
    refundAdjustedContributionPerUnitPaise > 0
      ? Math.ceil(input.fixedCostPaise / refundAdjustedContributionPerUnitPaise)
      : null;

  return {
    costVariancePaise,
    costVariancePct,
    variableOverheadPaise,
    fullVariableCostPerUnitPaise,
    suggestedPricePaise,
    avgNetPricePaise,
    refundAdjustedContributionPerUnitPaise,
    breakEvenUnits,
  };
}

/** Café-level weighted break-even using verified fixed costs and actual sales mix.
 * Fails closed (null) if any item lacks contribution/units, total units <= 0,
 * fixed cost is missing/negative, or weighted contribution <= 0.
 */
export function calculateWeightedCafeBreakEven(
  items: readonly { units: number; contributionPerUnitPaise: number | null }[],
  fixedCostPaise: number | null
) {
  if (
    !items.length ||
    fixedCostPaise === null ||
    !Number.isFinite(fixedCostPaise) ||
    fixedCostPaise < 0
  ) {
    return { totalUnits: 0, weightedContributionPaise: null, breakEvenUnits: null };
  }
  let totalUnits = 0;
  let totalContribution = 0;
  for (const item of items) {
    if (
      !Number.isSafeInteger(item.units) ||
      item.units < 0 ||
      item.contributionPerUnitPaise === null ||
      !Number.isFinite(item.contributionPerUnitPaise)
    ) {
      return { totalUnits: 0, weightedContributionPaise: null, breakEvenUnits: null };
    }
    totalUnits += item.units;
    totalContribution += item.units * item.contributionPerUnitPaise;
  }
  if (totalUnits <= 0) {
    return { totalUnits: 0, weightedContributionPaise: null, breakEvenUnits: null };
  }
  const weightedContributionPaise = totalContribution / totalUnits;
  const breakEvenUnits =
    weightedContributionPaise > 0
      ? Math.ceil(fixedCostPaise / weightedContributionPaise)
      : null;
  return { totalUnits, weightedContributionPaise, breakEvenUnits };
}
export type RecipeCostLine={name:string;amount:string;unit:IngredientUnit;purchaseAmount:string;purchaseCost:string;purchaseUnit?:IngredientUnit|''};
const milliQuantity=(value:string):bigint|null=>{
 const v=value.trim();
 if(!/^\d+(\.\d{1,3})?$/.test(v)||Number(v)<=0||Number(v)>10000000)return null;
 const [whole,fraction='']=v.split('.');
 return BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
};
const dimension=(unit:IngredientUnit)=>unit==='g'||unit==='kg'?'mass':unit==='ml'||unit==='l'?'volume':unit==='each'?'count':null;
const toBaseMilli=(amount:bigint,unit:IngredientUnit)=>amount*(unit==='kg'||unit==='l'?1000n:1n);
const ceilDiv=(numerator:bigint,denominator:bigint)=>(numerator+denominator-1n)/denominator;
function gcd(a:bigint,b:bigint):bigint{while(b!==0n){const r=a%b;a=b;b=r;}return a;}
export function recipeBatchCost(lines:readonly RecipeCostLine[]):number|null {
 if(!lines.length||lines.length>100)return null;
 let numerator=0n,denominator=1n;
 const names=new Set<string>();
 for(const line of lines){
  const amount=milliQuantity(line.amount),basis=milliQuantity(line.purchaseAmount),cost=moneyPaise(line.purchaseCost);
  const name=line.name.trim().toLowerCase().replace(/\s+/g,' '),purchaseUnit=line.purchaseUnit||line.unit;
  if(!name||line.name.length>100||names.has(name)||!dimension(line.unit)||dimension(line.unit)!==dimension(purchaseUnit)||amount===null||basis===null||cost===null)return null;
  names.add(name);
  const n=toBaseMilli(amount,line.unit)*BigInt(cost),d=toBaseMilli(basis,purchaseUnit);
  numerator=numerator*d+n*denominator;denominator*=d;
  const common=gcd(numerator,denominator);numerator/=common;denominator/=common;
  if(numerator>100000000000n*denominator)return null;
 }
 return Number(ceilDiv(numerator,denominator)); // exact positive rationals, round batch upward once to paise
}
/** Manual recipe pricing only; requires explicit cost and sellable yield, not selling price or overhead. */
export function scenarioSuggestedPricePaise(batchCost:string,sellableYield:string):number|null {
 const cost=moneyPaise(batchCost),yieldCount=quantity(sellableYield);
 return cost!==null&&cost>0&&yieldCount!==null&&yieldCount>0?Number(ceilDiv(BigInt(cost)*3n,BigInt(yieldCount))):null;
}
/** Manual allocation of a prepared ingredient's batch cost across its usable output after measured loss. */
export function manualBatchYield(batchPaise:number|null,usableOutput:string,portionUsage:string,outputUnit:IngredientUnit,usageUnit:IngredientUnit){
 const output=milliQuantity(usableOutput),usage=milliQuantity(portionUsage);
 if(batchPaise===null||!Number.isSafeInteger(batchPaise)||batchPaise<0||output===null||usage===null||!dimension(outputUnit)||dimension(outputUnit)!==dimension(usageUnit))return null;
 const outputBase=toBaseMilli(output,outputUnit),usageBase=toBaseMilli(usage,usageUnit);
 if(usageBase>outputBase)return null;
 const portions=outputBase/usageBase;
 if(portions>10000000n)return null;
 const remainder=Number(outputBase%usageBase)/Number(toBaseMilli(1000n,outputUnit));
 return {wholePortions:Number(portions),remainingOutput:remainder,allocatedPaise:Number(ceilDiv(BigInt(batchPaise)*usageBase,outputBase))};
}
export type CostingDraft={version:1;rows:Scenario[];fixed:string;target:string};
export function parseCostingDraft(raw:unknown):CostingDraft {
 const obj=raw as Record<string,unknown>|null;
 if(!obj||Object.keys(obj).sort().join(',')!=='fixed,rows,target,version'||obj.version!==1||!Array.isArray(obj.rows)||obj.rows.length<1||obj.rows.length>50||typeof obj.fixed!=='string'||typeof obj.target!=='string'||obj.fixed.length>32||obj.target.length>32)throw Error('Invalid costing draft');
 const keys=['id','name','price','batchCost','yield','packaging','energy','water','other','units'] as const;
 const ids=new Set<string>();
 const rows=obj.rows.map((row,i)=>{
  if(!row||typeof row!=='object'||Object.keys(row).length!==keys.length||keys.some(k=>!Object.hasOwn(row,k)||typeof row[k]!=='string'||row[k].length>(k==='name'?100:32))||!row.id||ids.has(row.id))throw Error('Invalid scenario');
  ids.add(row.id);
  return {...Object.fromEntries(keys.map(k=>[k,row[k]])),id:String(i+1)} as Scenario;
 });
 return {version:1,rows,fixed:obj.fixed,target:obj.target};
}

export type IngredientUnit = 'g' | 'kg' | 'ml' | 'l' | 'each';

export function convertIngredientUnit(amount: number, fromUnit: IngredientUnit, toUnit: IngredientUnit): number | null {
  if (!Number.isFinite(amount) || amount < 0) return null;
  if (fromUnit === toUnit) return amount;
  if (fromUnit === 'g' && toUnit === 'kg') return amount / 1000;
  if (fromUnit === 'kg' && toUnit === 'g') return amount * 1000;
  if (fromUnit === 'ml' && toUnit === 'l') return amount / 1000;
  if (fromUnit === 'l' && toUnit === 'ml') return amount * 1000;
  return null;
}

export type CostingAlertKind = 'missing_cost' | 'incomplete_recipe' | 'cost_increase';
export type CostingAlert = { kind: CostingAlertKind; message: string };

export function evaluateRecipeCostingAlerts(params: {
  lines: readonly RecipeCostLine[];
  approvedRecipeCount: number;
  unverifiedIngredientCount: number;
  historicalFifoPerServingPaise: number | null;
  estimatedCurrentPerServingPaise: number | null;
  costIncreaseThresholdPct?: number;
}): CostingAlert[] {
  const alerts: CostingAlert[] = [];
  const missingCostLines = params.lines.filter((l) => {
    const cost = moneyPaise(l.purchaseCost);
    return cost === null || cost <= 0;
  });
  if (missingCostLines.length > 0) {
    alerts.push({
      kind: 'missing_cost',
      message: `${missingCostLines.length} ingredient(s) missing verified purchase cost.`,
    });
  }
  if (params.approvedRecipeCount <= 0 || params.unverifiedIngredientCount > 0) {
    alerts.push({
      kind: 'incomplete_recipe',
      message: `Incomplete recipe: approved=${params.approvedRecipeCount}, unverified=${params.unverifiedIngredientCount}.`,
    });
  }
  const threshold = params.costIncreaseThresholdPct ?? 10;
  if (
    params.historicalFifoPerServingPaise !== null &&
    params.historicalFifoPerServingPaise > 0 &&
    params.estimatedCurrentPerServingPaise !== null
  ) {
    const pct = ((params.estimatedCurrentPerServingPaise - params.historicalFifoPerServingPaise) / params.historicalFifoPerServingPaise) * 100;
    if (pct > threshold) {
      alerts.push({
        kind: 'cost_increase',
        message: `Estimated current cost (+${pct.toFixed(1)}%) exceeds historical FIFO cost.`,
      });
    }
  }
  return alerts;
}

export function buildPosReviewExport(params: {
  productId: string;
  productName: string;
  recommendedSellingPricePaise: number;
  estimatedCostPerServingPaise: number;
  historicalFifoPerServingPaise: number | null;
  foodCostPercent: number | null;
}) {
  return {
    exportVersion: 1 as const,
    readOnlyRecommendation: true as const,
    autoMutatePos: false as const,
    productId: params.productId,
    productName: params.productName,
    recommendedSellingPricePaise: params.recommendedSellingPricePaise,
    estimatedCostPerServingPaise: params.estimatedCostPerServingPaise,
    historicalFifoPerServingPaise: params.historicalFifoPerServingPaise,
    foodCostPercent: params.foodCostPercent,
    generatedAt: new Date().toISOString(),
  };
}
