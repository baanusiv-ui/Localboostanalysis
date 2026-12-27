// Reviewed public evidence only. No provider calls or raw answer storage.
const requireValid=ok=>{if(!ok)throw Error('Invalid brand evidence');};
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(v);
const label=v=>typeof v==='string'&&v.length<=180&&v.trim()===v&&/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} .,'’?!&()_-]*$/u.test(v);
const instant=(s,now)=>{
 requireValid(typeof s==='string'&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s&&Date.parse(s)<=now);
 return Date.parse(s);
};
export const istMonth=ms=>new Date(ms+19800000).toISOString().slice(0,7);
export function months(month,now=Date.now()){
 const today=istMonth(now);
 requireValid(typeof month==='string'&&/^20\d\d-(0[1-9]|1[012])$/.test(month)&&month<=today&&month>='2020-01');
 return [month,new Date(Date.parse(month+'-01')-86400000).toISOString().slice(0,7)];
}
function citation(s){
 requireValid(typeof s==='string'&&s.length<=500&&/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/[^?#]*$/.test(s));
 const url=new URL(s);
 requireValid(url.href===s&&!url.hostname.endsWith('.local')&&!url.hostname.endsWith('.internal'));
 return s;
}
function validate(doc,scope,month,now){
 requireValid(doc?.organizationId===scope.organizationId&&doc.outletId===scope.outletId&&doc.schemaVersion===1&&
  doc.source==='reviewed_manual_observation'&&doc.month===month&&id(doc.setId)&&id(doc.approvalRef));
 const approval=instant(doc.approvedAt,now),review=instant(doc.reviewedAt,now);
 requireValid(approval<=review&&Array.isArray(doc.samples)&&doc.samples.length>0&&doc.samples.length<=100);
 const seen=new Set(),refs=new Set(),queries=new Map();
 const samples=doc.samples.map(s=>{
  const {queryId,query,engine,model,version,language,geography,state}=s;
  requireValid(id(queryId)&&[query,engine,model,version,geography].every(label)&&['ta','en','hi'].includes(language));
  const queryKey=JSON.stringify([queryId,language]);
  requireValid(!queries.has(queryKey)||queries.get(queryKey)===query);
  queries.set(queryKey,query);
  const identity={queryId,query,engine,model,version,language,geography};
  const key=JSON.stringify([query,engine,model,version,language,geography]);
  requireValid(!seen.has(key));seen.add(key);
  requireValid(['missing','blocked','no_result','mentioned','not_mentioned'].includes(state));
  if(state==='missing') {
   requireValid(s.observedAt==null&&s.evidenceRef==null&&s.citations==null);
   return {...identity,state,observedAt:null,evidenceRef:null,citations:null};
  }
  const at=instant(s.observedAt,review);
  requireValid(at>=approval&&istMonth(at)===month&&id(s.evidenceRef)&&!refs.has(s.evidenceRef));refs.add(s.evidenceRef);
  const answered=state==='mentioned'||state==='not_mentioned';
  requireValid(answered?Array.isArray(s.citations)&&s.citations.length<=10:s.citations==null);
  const citations=answered?[...new Set(s.citations.map(citation))]:null;
  return {...identity,state,observedAt:s.observedAt,evidenceRef:s.evidenceRef,citations};
 });
 return {setId:doc.setId,approvalRef:doc.approvalRef,approvedAt:doc.approvedAt,reviewedAt:doc.reviewedAt,month,samples,
  schemaVersion:1,source:doc.source,organizationId:scope.organizationId,outletId:scope.outletId};
}
export function brandPeriod(doc,scope,month,now=Date.now()){
 if(doc===undefined)return {state:'missing',report:null};
 try{return {state:'reported',report:validate(doc,scope,month,now)};}
 catch{return {state:'invalid',report:null};}
}
export function compareBrand(current,previous){
 const answered=s=>s?.state==='mentioned'||s?.state==='not_mentioned';
 const key=s=>JSON.stringify([s.queryId,s.query,s.engine,s.model,s.version,s.language,s.geography]);
 const prior=new Map(previous?.setId===current.setId?previous.samples.map(s=>[key(s),s]):[]);
 const rows=current.samples.map(s=>{
  const before=prior.get(key(s));
  const change=answered(s)&&answered(before)?Number(s.state==='mentioned')-Number(before.state==='mentioned'):null;
  return {...s,change,previous:before?.state??null};
 });
 const matched=rows.filter(s=>s.change!==null);
 return {rows,answered:rows.filter(answered).length,mentions:rows.filter(s=>s.state==='mentioned').length,
  matched:matched.length,change:matched.length?matched.reduce((n,s)=>n+s.change,0):null};
}
