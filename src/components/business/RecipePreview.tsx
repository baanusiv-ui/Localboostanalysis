import {useState} from 'react';
import {recipePreview} from '../../lib/recipePreview';
export function RecipePreview(){
 const [text,edit]=useState('');
 const [rows,set]=useState<ReturnType<typeof recipePreview>>([]);
 const [error,show]=useState('');
 return <details>
  <summary>Preview POS recipe extraction</summary>
  <p>Paste approved tab-separated text from the POS workflow, including the header below. Review every row against the master. This unsaved preview never changes recipes or approves ingredient IDs.</p>
  <pre className="overflow-auto">{'recipeId\tversion\tyield\tingredientId\tquantity\tunit\tallergens'}</pre>
  <label>Extracted recipe rows<textarea className="w-full" value={text} onChange={e=>{edit(e.target.value);set([]);show('');}}/></label>
  <button type="button" disabled={!text.trim()} onClick={()=>{try{set(recipePreview(text));}catch(e){show((e as Error).message);}}}>Validate extraction</button>
  {error&&<p role="alert">{error}</p>}
  {rows.length>0&&<><p role="status">{rows.filter(r=>r.issues.length).length} of {rows.length} rows need correction. POS matching and approval remain required.</p>
   {rows.map(r=><p className="break-all" key={r.line}>Row {r.line} · {r.recipe} {r.version} · yield {r.portions} · {r.item} {r.quantity} {r.unit} · allergens {r.allergens} · {r.issues.join(', ')||'Format checked'}</p>)}</>}
 </details>;
}
