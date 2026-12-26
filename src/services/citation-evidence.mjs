// Fixed outlet's public listing observations, not live directory crawling.
export const citationProviders=[
 {id:'google_business_profile',label:'Google Business Profile',documentId:'citation:gbp:10795263805288867929',hosts:['maps.google.com'],source:'windsor_ai_verified_read'},
 {id:'apple_maps',label:'Apple Maps',documentId:'citation:apple_maps',hosts:['maps.apple.com'],source:'manual_listing_observation'},
 {id:'bing_maps',label:'Bing Maps',documentId:'citation:bing_maps',hosts:['bing.com','www.bing.com'],source:'manual_listing_observation'},
 {id:'justdial',label:'Justdial',documentId:'citation:justdial',hosts:['justdial.com','www.justdial.com'],source:'manual_listing_observation'},
];
export const citationFields=/** @type {const} */ (['name','address','phone']);
const googleRef='https://maps.google.com/maps?cid=15321916603633909935';
const clean=(v,max)=>v===null?null:typeof v==='string'&&v.trim()&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v)?v.trim():undefined;
function reference(v,spec){
 if(typeof v!=='string'||v.length>512)return false;
 try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&spec.hosts.includes(u.hostname)&&(u.pathname!=='/'||u.search.length>1)&&
 (spec.id!=='google_business_profile'||u.href===googleRef);}
 catch{return false;}
}
const normText=v=>v.normalize('NFKC').toLocaleLowerCase('en-IN').replace(/\s+/gu,' ').trim();
function normPhone(v){
 if(!/^[+0-9 ()-]+$/.test(v))return null;
 const d=v.replace(/\D/g,'');
 if(d.length===10)return d;
 if(d.length===11&&d.startsWith('0'))return d.slice(1);
 if(d.length===12&&d.startsWith('91'))return d.slice(2);
 return null;
}
export function parseCitationRecord(raw,spec,now=Date.now()){
 if(!raw||raw.schemaVersion!==1||raw.provider!==spec.id||raw.source!==spec.source||raw.syncMode!=='manual_import'||raw.documentId!==spec.documentId||
 (spec.id==='google_business_profile'&&raw.locationId!=='locations/10795263805288867929')||!reference(raw.reference,spec))throw Error('Invalid citation');
 const ts=typeof raw.observedAt==='string'?Date.parse(raw.observedAt):NaN;
 if(!Number.isFinite(ts)||ts>now+60000)throw Error('Invalid observation date');
 const name=clean(raw.name,120),address=clean(raw.address,300),phone=clean(raw.phone,40);
 if(name===undefined||address===undefined||phone===undefined||(phone!==null&&!normPhone(phone)))throw Error('Invalid public NAP');
 return {schemaVersion:1,documentId:spec.documentId,provider:spec.id,source:spec.source,syncMode:'manual_import',locationId:spec.id==='google_business_profile'?'locations/10795263805288867929':null,
  reference:raw.reference,observedAt:new Date(ts).toISOString(),name,address,phone};
}
export function summarizeCitations(rows,now=Date.now()){
 if(!Array.isArray(rows)||rows.length>4)throw Error('Invalid citation envelope');
 const seen=new Set();
 const results=citationProviders.map(spec=>{
  const matches=rows.filter(r=>r?.documentId===spec.documentId);
  if(matches.length===0)return {provider:spec.id,label:spec.label,state:'unknown',record:null};
  if(matches.length!==1)throw Error('Duplicate citation');
  seen.add(spec.documentId);
  try{const record=parseCitationRecord(matches[0],spec,now);return {provider:spec.id,label:spec.label,state:now-Date.parse(record.observedAt)>30*86400000?'stale':'reported',record};}
  catch{return {provider:spec.id,label:spec.label,state:'invalid',record:null};}
 });
 if(seen.size!==rows.length)throw Error('Unexpected citation');
 const canonical=results[0];
 return results.map(r=>({...r,comparison:Object.fromEntries(citationFields.map(field=>{
  if(r.provider==='google_business_profile'||r.state!=='reported'||canonical.state!=='reported'||r.record?.[field]==null||canonical.record?.[field]==null)return [field,'unknown'];
  const normalize=field==='phone'?normPhone:normText;
  return [field,normalize(r.record[field])===normalize(canonical.record[field])?'match':'different_text'];
 }))}));
}
