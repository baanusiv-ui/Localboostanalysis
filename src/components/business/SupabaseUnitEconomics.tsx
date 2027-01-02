import {RecipePreview} from './RecipePreview';
import {useRef,useState} from 'react';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';
import {emptyScenario,unitEconomics,scenarioMenu,moneyPaise,recordedCostPerServing,recordedProductEconomics,calculateWeightedCafeBreakEven,recipeBatchCost,scenarioSuggestedPricePaise,manualBatchYield,parseCostingDraft,type RecipeCostLine,type IngredientUnit,type Scenario,type DemandRow} from '../../lib/unitEconomics';
import {periodWindow,type ExecutivePeriod,formatInr} from '../../lib/executiveDashboard';
import type {ExchangeLoad} from '../../lib/executivePosExchange';
import {latestDailySnapshots} from '../../lib/candidateDemand';
import {COSTING_VIEWS,type CostingView} from '../../lib/candidateNavigation';

const ingredientUnits=['g','kg','ml','l','each'] as const;
const unitOptions=ingredientUnits.map(unit=><option key={unit} value={unit}>{unit}</option>);
const inr=(paise:number|null|undefined)=>paise==null?'Not available':formatInr(paise/100,2)??'Not available';
const fields: {key:Exclude<keyof Scenario,'id'|'name'>;label:string;integer?:boolean}[]=[
 {key:'price',label:'Net selling price per serving (₹)'},
 {key:'batchCost',label:'Ingredient cost per batch (₹)'},
 {key:'yield',label:'Sellable servings per batch',integer:true},
 {key:'packaging',label:'Packaging per serving (₹)'},
 {key:'energy',label:'Energy per serving (₹)'},
 {key:'water',label:'Water per serving (₹)'},
 {key:'other',label:'Other variable costs per serving (₹)'},
 {key:'units',label:'Expected net servings in scenario period',integer:true},
];
const advice={Star:'Maintain quality and availability',Plowhorse:'Review portion cost and price',Puzzle:'Test placement and promotion',Dog:'Review formulation and demand before removal'};
function Demand({exchange,period,now}:{exchange:ExchangeLoad|null|undefined;period:ExecutivePeriod;now:number}){
 const win=periodWindow(period,now);
 const days=latestDailySnapshots(exchange?.productDemandByDay??[],win,now);
 const byProduct=new Map<string,number>();
 let overflow=false;
 for(const d of days)for(const r of d.rows){
  const total=(byProduct.get(r.productId)??0)+r.grossUnitsSold;
  if(!Number.isSafeInteger(total))overflow=true;
  byProduct.set(r.productId,total);
 }
 const ranked:DemandRow[]=[...byProduct].map(([productId,grossUnitsSold])=>({productId,grossUnitsSold})).sort((a,b)=>b.grossUnitsSold-a.grossUnitsSold||a.productId.localeCompare(b.productId));
 return <section><h3>POS product demand</h3>
 <p>Gross posted units before refunds · {win.startDate} to {win.endDate} (IST). {win.provisional?'Today is provisional. ':''}Candidate data only; not verified net sales or profitability.</p>
 {!exchange?<p>POS demand not loaded.</p>:exchange.disabled?<p>POS exchange disabled.</p>:<>
 <p>{days.length}/{win.days} day(s) with valid item demand. Missing days are not zero; even reported days do not certify complete trading coverage.</p>
 {!days.length||overflow?<p>Product demand unavailable.</p>:!ranked.length?<p>No product demand recorded in reported snapshots.</p>:
 <ResponsiveTableContainer ariaLabel="Gross product demand">
 <table><caption>Gross product demand in reported candidate snapshots</caption><thead><tr><th>Product ID</th><th>Gross units</th></tr></thead><tbody>{ranked.slice(0,100).map(r=><tr key={r.productId}><td>{r.productId}</td><td>{r.grossUnitsSold}</td></tr>)}</tbody></table></ResponsiveTableContainer>}
 {ranked.length>100&&<p>Showing top 100 product rows.</p>}
 </>}
 </section>;
}
function RecordedEconomics({exchange,period,now,fixedCost}:{exchange:ExchangeLoad|null|undefined;period:ExecutivePeriod;now:number;fixedCost:string}){
 const win=periodWindow(period,now);
 const days=latestDailySnapshots(exchange?.economicsByDay??[],win,now);
 const latest=days.slice().sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt))[0];
 const items=new Map<string,{productId:string;units:number;costed:number;gross:number;fifo:number|null}>();
 let overflow=false;
 for(const d of days)for(const r of d.economics.items){
  const item=items.get(r.productId)??{productId:r.productId,units:0,costed:0,gross:0,fifo:0};
  item.units+=r.grossUnitsSold;item.costed+=r.costedUnits;item.gross+=r.postedLineTotalPaise;
  item.fifo=item.fifo===null||r.recordedFifoCostPaise===null?null:item.fifo+r.recordedFifoCostPaise;
  if(![item.units,item.costed,item.gross,...(item.fifo===null?[]:[item.fifo])].every(Number.isSafeInteger))overflow=true;
  items.set(r.productId,item);
 }
 const ranked=[...items.values()].sort((a,b)=>b.gross-a.gross||a.productId.localeCompare(b.productId));
 const cafeBreakEven=calculateWeightedCafeBreakEven(ranked.map(r=>{const e=recordedProductEconomics({productId:r.productId,grossUnitsSold:r.units,postedLineTotalPaise:r.gross,costedUnits:r.costed,recordedFifoCostPaise:r.fifo});return {units:r.units,contributionPerUnitPaise:e.contributionPerUnitPaise};}),moneyPaise(fixedCost));
 return <section><h3>POS recorded item economics</h3><p>Candidate posted line totals include applicable tax and allocated discount; subsequent refunds are not attributed. Historical FIFO per serving is calculated only for fully costed reported units; it is not the current recipe cost. Recorded FIFO cost is not full variable cost or net contribution. Do not classify actual profitability from this table.</p>
 {exchange?.disabled||!days.length?<p>Economics extension unavailable for this period. Missing data is not zero.</p>:<>
 <p>{days.length}/{win.days} days with economics extension. {win.provisional?'Today is provisional. ':''}Reported days do not certify complete trading coverage.</p>
 {overflow?<p>Aggregate exceeds safe calculation bounds.</p>:!ranked.length?<p>No item sales recorded in these snapshots.</p>:
 <ResponsiveTableContainer ariaLabel="Recorded item economics">
 <table><caption>Reported gross posted item data only</caption><thead><tr><th>Product ID</th><th>Gross units</th><th>Posted line total</th><th>Costed units</th><th>Recorded FIFO cost</th><th>Historical FIFO / serving</th><th>Avg posted price</th><th>Food cost ×3 (suggested)</th><th>Contribution / unit</th><th>Food cost %</th></tr></thead><tbody>{ranked.slice(0,100).map(r=>{const e=recordedProductEconomics({productId:r.productId,grossUnitsSold:r.units,postedLineTotalPaise:r.gross,costedUnits:r.costed,recordedFifoCostPaise:r.fifo});return <tr key={r.productId}><td>{r.productId}</td><td>{r.units}</td><td>{inr(r.gross)}</td><td>{r.costed}/{r.units}</td><td>{inr(r.fifo)}</td><td>{inr(recordedCostPerServing(r.units,r.costed,r.fifo))}</td><td>{inr(e.avgSellingPricePaise)}</td><td>{inr(e.suggestedPricePaise)}</td><td>{inr(e.contributionPerUnitPaise)}</td><td>{e.foodCostPct===null?'Not available':e.foodCostPct.toFixed(1)+'%'}</td></tr>;})}</tbody></table></ResponsiveTableContainer>}
 {ranked.length>100&&<p>Showing top 100 item rows.</p>}
 {ranked.length>0&&<div className="bi-econ-card"><h3>Café-level weighted break-even (historical FIFO mix)</h3><p>Uses the fixed cost entered above and historical posted mix (before refunds &amp; variable overheads). Actual FIFO cost is kept separate from estimated recipe cost.</p><dl className="bi-econ-result"><div><dt>Total posted units</dt><dd>{cafeBreakEven.totalUnits}</dd></div><div><dt>Weighted contribution / unit</dt><dd>{inr(cafeBreakEven.weightedContributionPaise)}</dd></div><div><dt>Break-even units</dt><dd>{cafeBreakEven.breakEvenUnits??'Enter verified fixed cost & ensure full FIFO coverage'}</dd></div></dl></div>}
 {latest&&<><h3>Approved BOM readiness</h3><p>Latest reported master metadata in selected period, published {new Date(latest.publishedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST. This is not historical recipe costing or proof of stock availability.</p>
 {latest.economics.bomReadiness.length===0?<p>No approved recipe readiness rows published.</p>:
 <ResponsiveTableContainer ariaLabel="Approved BOM readiness">
 <table><caption>Recipe master readiness at publication</caption><thead><tr><th>Product ID</th><th>Approved recipes</th><th>Unverified ingredient lines</th><th>Yield portions</th></tr></thead><tbody>{latest.economics.bomReadiness.slice(0,100).map(r=><tr key={r.productId}><td>{r.productId}</td><td>{r.approvedRecipeCount}</td><td>{r.unverifiedIngredientCount}</td><td>{r.recipeYieldPortions??'Not available'}</td></tr>)}</tbody></table></ResponsiveTableContainer>}
 {latest.economics.bomReadiness.length>100&&<p>Showing first 100 readiness rows.</p>}</>}
 </>}
 </section>;
}
export function SupabaseUnitEconomics({exchange,period,now,view,onViewChange}:{exchange:ExchangeLoad|null|undefined;period:ExecutivePeriod;now:number;view?:CostingView;onViewChange?:(view:CostingView)=>void}){
 const nextId=useRef(2);
 const [rows,setRows]=useState<Scenario[]>(()=>[emptyScenario('1')]);
 const [fixed,setFixed]=useState('');
 const [target,setTarget]=useState('');
 const [localSelected,setLocalSelected]=useState<CostingView>('economics');
 const selected=view??localSelected;
 const setSelected=(next:CostingView)=>{if(onViewChange)onViewChange(next);else setLocalSelected(next);};
 const [draft,setDraft]=useState<Scenario>(()=>emptyScenario('draft'));
 const [concept,setConcept]=useState('');
 const blankLine=():RecipeCostLine=>({name:'',amount:'',unit:'g',purchaseAmount:'',purchaseCost:''});
 const [ingredients,setIngredients]=useState<RecipeCostLine[]>(()=>[blankLine()]);
 const [fileMessage,setFileMessage]=useState('');
 const batch=recipeBatchCost(ingredients);
 const [usableOutput,setUsableOutput]=useState('');
 const [portionUsage,setPortionUsage]=useState('');
 const [outputUnit,setOutputUnit]=useState<IngredientUnit>('ml');
 const [usageUnit,setUsageUnit]=useState<IngredientUnit>('ml');
 const allocation=manualBatchYield(batch,usableOutput,portionUsage,outputUnit,usageUnit);
 const editLine=(index:number,key:keyof RecipeCostLine,value:string)=>setIngredients(prev=>prev.map((line,i)=>i===index?{...line,[key]:value}:line));
 const exportDraft=()=>{
  const payload=parseCostingDraft({version:1,rows,fixed,target});
  const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='paanagam-costing-plan.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 const importDraft=async(file:File)=>{
  try{
   if(file.size>100000)throw Error('File too large');
   const value=parseCostingDraft(JSON.parse(await file.text()));
   setRows(value.rows);setFixed(value.fixed);setTarget(value.target);nextId.current=value.rows.length+1;setSelected('economics');setFileMessage('Costing plan loaded. Review all values before use.');
  }catch{setFileMessage('Invalid costing plan. Existing scenarios were preserved.');}
 };
 const update=(id:string,k:keyof Scenario,v:string)=>setRows(prev=>prev.map(r=>r.id===id?{...r,[k]:v}:r));
 const menu=scenarioMenu(rows,fixed);
 const targetPaise=moneyPaise(target);
 const targetPct=targetPaise===null?null:targetPaise/100;
 const editor=(row:Scenario,onChange:(k:keyof Scenario,v:string)=>void)=><div className="bi-econ-fields">
 <label>Menu item<input value={row.name} maxLength={100} onChange={e=>onChange('name',e.target.value)}/></label>
 {fields.map(f=><label key={f.key}>{f.label}<input type="number" min="0" step={f.integer?'1':'0.01'} value={row[f.key]} onChange={e=>onChange(f.key,e.target.value)}/></label>)}
 </div>;
 const result=(row:Scenario)=>{
  const r=unitEconomics(row);
  const suggested=scenarioSuggestedPricePaise(row.batchCost,row.yield);
  return <>
  <p>Scenario food cost ×3 (not an approved POS price): <strong>{inr(suggested)}</strong></p>
  {!r?<p>Enter all costs and a positive selling price and sellable yield. Enter 0 explicitly for a cost known to be zero.</p>:<dl className="bi-econ-result">
   <div><dt>Recipe cost / serving</dt><dd>{inr(r.ingredient)}</dd></div>
   <div><dt>Variable cost / serving</dt><dd>{inr(r.cost)}</dd></div>
   <div><dt>Contribution / serving</dt><dd>{inr(r.contribution)}</dd></div>
   <div><dt>Contribution margin</dt><dd>{r.marginPct.toFixed(1)}%</dd></div>
   <div><dt>Food cost</dt><dd>{r.foodCostPct.toFixed(1)}%</dd></div>
   {targetPct!==null&&targetPct>0&&targetPct<=100&&<div><dt>Minimum price for food-cost target</dt><dd>{inr(Math.ceil(r.ingredient/(targetPct/100)))}</dd></div>}
  </dl>}
  </>;
 };
 return <section className="bi-economics" aria-label="Unit Economics and Menu Engineering">
 <h2>Unit Economics &amp; Menu Engineering</h2>
 <p>Read-only advisory workspace. Recorded gross item economics and BOM readiness appear when the optional exchange extension is published. Actual FIFO recipe costing, item-level net sales and attributed refunds are not yet available. All costing and volume inputs below are owner-entered scenarios, not POS records. Verified POS BOM cost ×3 and approved POS selling prices are unavailable in this candidate projection. Scenario calculations do not approve or replace Ginger Tea or Filter Coffee prices. Plans can be saved to or loaded from a local JSON file; nothing is uploaded, saved on the server or published to POS.</p>
 <div className="bi-controls">{COSTING_VIEWS.map(([key,label])=><button key={key} type="button" aria-pressed={selected===key} onClick={()=>setSelected(key)}>{label}</button>)}</div>
 {selected==='economics'&&<>
 <div className="bi-controls">
  <button type="button" onClick={()=>{try{exportDraft();setFileMessage('Local plan exported. Keep business cost data private.');}catch{setFileMessage('Unable to export costing plan.');}}}>Save costing plan file</button>
  <label>Load costing plan (replaces current scenarios)<input type="file" accept=".json,application/json" onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void importDraft(file);}}/></label>
 </div>
 {fileMessage&&<p role="status">{fileMessage}</p>}
 <details className="bi-econ-card"><summary>Ingredient batch-cost worksheet (manual)</summary>
 <p>Enter usage and purchase quantity with compatible units (g/kg, ml/l, or each). Use verified POS purchase rates; this worksheet does not fetch ingredient master prices. Cost represents the full purchase quantity. Combine duplicate ingredient names into a single quantity. No calculation if any input is missing or incompatible.</p>
 {ingredients.map((line,i)=><div className="bi-econ-fields" key={i}>
  <label>Ingredient {i+1}<input value={line.name} maxLength={100} onChange={e=>editLine(i,'name',e.target.value)}/></label>
  <label>Usage unit<select value={line.unit} onChange={e=>editLine(i,'unit',e.target.value)}>{unitOptions}</select></label>
  <label>Purchase unit<select value={line.purchaseUnit??''} onChange={e=>editLine(i,'purchaseUnit',e.target.value)}><option value="">Same as usage</option>{unitOptions}</select></label>
  <label>Recipe batch quantity<input type="number" min="0" step="0.001" value={line.amount} onChange={e=>editLine(i,'amount',e.target.value)}/></label>
  <label>Purchase quantity<input type="number" min="0" step="0.001" value={line.purchaseAmount} onChange={e=>editLine(i,'purchaseAmount',e.target.value)}/></label>
  <label>Purchase cost (₹)<input type="number" min="0" step="0.01" value={line.purchaseCost} onChange={e=>editLine(i,'purchaseCost',e.target.value)}/></label>
  {ingredients.length>1&&<button type="button" onClick={()=>setIngredients(prev=>prev.filter((_,n)=>n!==i))}>Remove ingredient {i+1}</button>}
 </div>)}
 <button type="button" disabled={ingredients.length>=100} onClick={()=>setIngredients(prev=>[...prev,blankLine()])}>Add ingredient</button>
 <p>Calculated ingredient batch cost: {inr(batch)}</p>
 <button type="button" disabled={batch===null} onClick={()=>{if(batch!==null)update(rows[0].id,'batchCost',(batch/100).toFixed(2));}}>Copy batch total to scenario item 1</button>
 <p>Batch total rounds upward once in paise; scenario price rounds upward after multiplying per-serving food cost by three. Saved plan files retain the copied batch total, not individual worksheet lines. Enter sellable yield after wastage in the scenario.</p>
 <fieldset className="bi-econ-card"><legend>Prepared ingredient yield (manual, optional)</legend>
 <p>Use the raw inputs above for a prepared ingredient only. Enter actual usable output after losses and the quantity consumed per serving. Allocate the prepared ingredient once in the final recipe; do not count its raw ingredients again. This is not a POS BOM.</p>
 <div className="bi-econ-fields">
 <label>Usable batch output<input type="number" min="0" step="0.001" value={usableOutput} onChange={e=>setUsableOutput(e.target.value)}/></label>
 <label>Output unit<select value={outputUnit} onChange={e=>setOutputUnit(e.target.value as IngredientUnit)}>{unitOptions}</select></label>
 <label>Prepared ingredient per serving<input type="number" min="0" step="0.001" value={portionUsage} onChange={e=>setPortionUsage(e.target.value)}/></label>
 <label>Serving usage unit<select value={usageUnit} onChange={e=>setUsageUnit(e.target.value as IngredientUnit)}>{unitOptions}</select></label>
 </div>
 {allocation?<dl><dt>Whole portions possible</dt><dd>{allocation.wholePortions}</dd><dt>Remaining usable output (not automatically waste)</dt><dd>{allocation.remainingOutput} {outputUnit}</dd><dt>Prepared ingredient cost / serving (rounded up)</dt><dd>{inr(allocation.allocatedPaise)}</dd></dl>:<p>Prepared ingredient allocation unavailable until cost and positive compatible yield inputs are complete.</p>}
 <p>Allocation excludes other serving ingredients. Add those in the final recipe scenario separately; do not copy this partial cost as the full serving cost.</p>
 </fieldset>
 </details>
 <label>Optional food cost target (%)<input type="number" min="0.01" max="100" step="0.01" value={target} onChange={e=>setTarget(e.target.value)}/></label>
 {rows.map((row,i)=><section className="bi-econ-card" key={row.id}><h3>Scenario item {i+1}</h3>{editor(row,(k,v)=>update(row.id,k,v))}{result(row)}
 {rows.length>1&&<button type="button" onClick={()=>setRows(prev=>prev.filter(r=>r.id!==row.id))}>Remove scenario item {i+1}</button>}</section>)}
 <button type="button" disabled={rows.length>=50} onClick={()=>{const id=String(nextId.current++);setRows(prev=>[...prev,emptyScenario(id)]);}}>Add scenario item</button>
 <p>Change the net selling price to simulate pricing; combine ingredient batch cost and sellable yield for recipe costing. Do not include fixed expenses in per-unit costs.</p>
 </>}
 {selected==='engineering'&&<>
 <Demand exchange={exchange} period={period} now={now}/>
 <RecordedEconomics exchange={exchange} period={period} now={now} fixedCost={fixed}/>
 <h3>Scenario menu matrix</h3><p>Classifies only the entered scenario basket, not the actual POS menu. Popularity threshold = 70% of equal item share; high contribution = at least the quantity-weighted average contribution. Use one comparable category and period.</p>
 <label>Fixed costs for the same scenario period (₹)<input type="number" min="0" step="0.01" value={fixed} onChange={e=>setFixed(e.target.value)}/></label>
 {!menu?<p>Enter at least two distinct, fully costed items with valid expected servings and positive total demand under Unit Economics.</p>:<>
 <dl className="bi-econ-result"><div><dt>Expected contribution</dt><dd>{inr(menu.totalContribution)}</dd></div><div><dt>Weighted contribution / serving</dt><dd>{inr(menu.weightedContribution)}</dd></div><div><dt>Break-even servings at assumed mix</dt><dd>{menu.breakEvenUnits??'Not available'}</dd></div><div><dt>Popularity threshold</dt><dd>{(menu.popularityThreshold*100).toFixed(1)}%</dd></div></dl>
 <ResponsiveTableContainer ariaLabel="Scenario menu engineering">
 <table><caption>Owner-entered scenario only</caption><thead><tr><th>Item</th><th>Units</th><th>Unit contribution</th><th>Popularity</th><th>Class</th><th>Action</th></tr></thead><tbody>{menu.rows.map(r=><tr key={r.id}><td>{r.name}</td><td>{r.units}</td><td>{inr(r.economics?.contribution)}</td><td>{(r.popularity*100).toFixed(1)}%</td><td>{r.classification}</td><td>{advice[r.classification]}</td></tr>)}</tbody></table></ResponsiveTableContainer>
 </>}
 <button type="button" onClick={()=>setSelected('economics')}>Edit scenario costs and volumes</button>
 </>}
 {selected==='lab'&&<>
 <h3>New Menu Lab — unsaved concept</h3><p>Adapted from the earlier concept → BOM/yield → trial → owner review workflow. This is a local costing draft; SOP dispatch, saved trials, AI generation, approval and publication are unavailable in this candidate.</p>
 <RecipePreview/>
 <label>Concept and demand rationale<textarea value={concept} maxLength={1000} onChange={e=>setConcept(e.target.value)}/></label>
 {editor(draft,(k,v)=>setDraft(r=>({...r,[k]:v})))}{result(draft)}
 <button type="button" disabled={!draft.name.trim()||!unitEconomics(draft)||rows.length>=50} onClick={()=>{const id=String(nextId.current++);setRows(prev=>[...prev,{...draft,id}]);setDraft(emptyScenario('draft'));setConcept('');setSelected('economics');}}>Copy costing draft to scenario</button>
 <p>Before any POS launch, verify actual recipe yield and FIFO inputs, run a trial, obtain explicit owner approval and create the item in POS.</p>
 </>}
 </section>;
}
