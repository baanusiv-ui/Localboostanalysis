/** Tab-separated, owner-reviewed extraction only. No uploads, writes or executable formulas. */
export function recipePreview(source:string){
 const columns='recipeId\tversion\tyield\tingredientId\tquantity\tunit\tallergens';
 if(source.length>64000)throw Error('Maximum 64,000 characters.');
 const [header,...lines]=source.replace(/\r?\n$/,'').split(/\r?\n/);
 if(header!==columns||!lines.length||lines.length>250)throw Error('Use the specified header and 1–250 rows.');
 const ids=new Set<string>(),versions=new Map<string,string>();
 const id=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
 return lines.map((line,index)=>{
  const cells=line.split('\t');
  const [recipe,version,portions,item,quantity,unit,allergens]=cells;
  const issues:string[]=[];
  if(cells.length!==7||![recipe,version,item].every(s=>s&&id.test(s)))issues.push('Check column mapping or ID');
  if(!/^[1-9]\d{0,5}$/.test(portions))issues.push('Missing or invalid yield');
  if(!/^\d{1,7}(\.\d{1,3})?$/.test(quantity)||Number(quantity)<=0||!['g','kg','ml','l','each'].includes(unit))issues.push('Check quantity and unit');
  if(!allergens?.trim()||allergens.length>150||/^[=+@-]/.test(allergens.trim()))issues.push('Review allergens');
  const identity=JSON.stringify([recipe,version,item]);
  if(ids.has(identity))issues.push('Duplicate ingredient');
  ids.add(identity);
  const definition=JSON.stringify([version,portions]);
  if(versions.has(recipe)&&versions.get(recipe)!==definition)issues.push('Conflicting version or yield');
  versions.set(recipe,definition);
  return {line:index+2,recipe,item,version,portions,quantity,unit,allergens,issues};
 });
}
