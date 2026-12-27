// Shared validation for bounded aggregate Search Console reports; no user-level events.
export const searchDimensionSpecs={
 queryPage:{aggregation:'query_page_period_rows',prefix:'gsc-query-page:96degree.co.in:'},
 googleAiPage:{aggregation:'google_gen_ai_page_period_rows',prefix:'gsc-gen-ai-page:96degree.co.in:'}
};
const dateOk=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const countOk=v=>Number.isSafeInteger(v)&&v>=0;
const publicPages=new Set(['/','/valayapatty-cafe',...['ta','en','hi'].flatMap(l=>['/'+l,'/'+l+'/menu'])]);
function safePage(v){
 if(typeof v!=='string'||v.length>500||v!==v.trim())throw Error('Invalid page');
 const url=new URL(v);
 if(url.origin!=='https://96degree.co.in'||url.username||url.password||url.search||url.hash||url.href!==v||!publicPages.has(url.pathname))throw Error('Non-public page');
 return url.href;
}
function safeTerm(v){
 // The approved import must remove personal/sensitive terms before storage.
 if(typeof v!=='string'||!v.trim()||v!==v.trim()||v.length>200||/[\u0000-\u001f\u007f<@>]/.test(v)||/\d{7,}/.test(v))throw Error('Invalid or sensitive query');
 return v;
}
export function validateDimensionReport(raw,kind,now=Date.now()){
 const spec=searchDimensionSpecs[kind];
 if(!spec||!raw||raw.schemaVersion!==2||raw.provider!=='searchconsole'||raw.accountId!=='sc-domain:96degree.co.in'||raw.source!=='windsor_ai_verified_read'||raw.syncMode!=='manual_import'||raw.aggregation!==spec.aggregation||raw.coverage!=='returned_rows_only'||!dateOk(raw.startDate)||!dateOk(raw.endDate)||raw.startDate>raw.endDate||Date.parse(raw.endDate)>now||Date.parse(raw.endDate)-Date.parse(raw.startDate)>366*86400000||raw.documentId!==spec.prefix+raw.startDate+':'+raw.endDate)throw Error('Invalid source/period');
 const ts=typeof raw.retrievedAt==='string'?Date.parse(raw.retrievedAt):NaN;
 if(!Number.isFinite(ts)||ts<Date.parse(raw.endDate)||ts>now+60000||!Array.isArray(raw.rows)||raw.rows.length>500)throw Error('Invalid report');
 const seen=new Set();
 const rows=raw.rows.map(v=>{
  if(!v||!countOk(v.clicks)||!countOk(v.impressions)||v.clicks>v.impressions)throw Error('Invalid counts');
  const page=safePage(v.page);
  let row;
  if(kind==='queryPage'){
   const query=safeTerm(v.query);
   if(v.impressions===0?v.position!==null:typeof v.position!=='number'||!Number.isFinite(v.position)||v.position<1)throw Error('Invalid position');
   row={query,page,clicks:v.clicks,impressions:v.impressions,position:v.position};
  }else{
   if(v.searchType!=='web')throw Error('Unsupported AI search type');
   row={page,searchType:'web',clicks:v.clicks,impressions:v.impressions};
  }
  const key=JSON.stringify(kind==='queryPage'?[row.query,page]:[page,row.searchType]);
  if(seen.has(key))throw Error('Duplicate dimension');
  seen.add(key);return row;
 });
 return {documentId:raw.documentId,schemaVersion:2,provider:'searchconsole',accountId:'sc-domain:96degree.co.in',source:'windsor_ai_verified_read',syncMode:'manual_import',aggregation:spec.aggregation,coverage:'returned_rows_only',startDate:raw.startDate,endDate:raw.endDate,retrievedAt:new Date(ts).toISOString(),rows};
}
// Explicit owner review heuristic, not a ranking forecast or a local Maps metric.
export function keywordReviewCandidate(row){
 return row.impressions>=20&&row.position!==null&&row.position>=8&&row.position<=20&&row.clicks/row.impressions<=0.03;
}

// Explicit query language only. Never infer where a searcher was located.
export function localIntent(query){
 const text=query.normalize('NFKC').toLowerCase();
 if(/(?:^|[^\p{L}\p{M}\d])(?:valaya?patty|valayapatti|namakkal|வளையப்பட்டி|நாமக்கல்)(?![\p{L}\p{M}\d])/u.test(text))return 'Place name';
 if(/\b(?:near\s+me|nearby|near\s+by)\b|அருகில்|पास में/u.test(text))return 'Proximity';
 return null;
}
