// Isolated SQL pilot for retained PBOS intelligence collections only.
// Not a production adapter or general Firestore replacement. Caller must have
// already verified Supabase membership and PBOS action-specific permissions.
const collections=new Set(['pbosGrowthAudits','pbosCompetitorSnapshots','pbosSentimentInsights','pbosSeoGeoReports','pbosAnalytics','pbosGrowthAlerts','pbosGrowthRecommendations','pbosMarketingMetrics','pbosReviews','pbosIntegrationStatus','pbosContentCalendar']);
const scopeValid=s=>typeof s==='string'&&s.length>0&&s.length<=128&&s===s.trim();
const idValid=s=>typeof s==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(s)&&s!=='.'&&s!=='..';
const invalid=()=>new Error('Unsupported intelligence document or scope');
function serialize(body){
 if(!body||typeof body!=='object'||Array.isArray(body))throw invalid();
 const walk=v=>{
  if(v===null||typeof v==='boolean'||typeof v==='string')return;
  if(typeof v==='number'&&Number.isFinite(v)&&(!Number.isInteger(v)||Number.isSafeInteger(v)))return;
  if(Array.isArray(v)){v.forEach(walk);return;}
  if(v&&Object.getPrototypeOf(v)===Object.prototype){Object.values(v).forEach(walk);return;}
  throw invalid();
 };
 walk(body);return JSON.stringify(body);
}
export function createScopedIntelligenceRepository({pool,authorization}){
 if(!pool||typeof pool.connect!=='function'||authorization?.ok!==true||
 !scopeValid(authorization.organizationId)||!scopeValid(authorization.outletId))throw invalid();
 const scope=[authorization.organizationId,authorization.outletId];
 const key=(collection,id)=>{
  if(!collections.has(collection)||!idValid(id))throw invalid();
  return [...scope,collection,id];
 };
 async function runTransaction(fn){
  const client=await pool.connect();let poisoned=false;
  try{
   await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
   const pending=[];
   const ctx={
    async get(collection,id){
     const r=await client.query('select body from pbos.intelligence_documents where organization_id=$1 and outlet_id=$2 and collection=$3 and document_id=$4',key(collection,id));
     return r.rows[0]?.body??null;
    },
    async list(collection,filter){
     if(!collections.has(collection))throw invalid();
     let sql='select document_id as id, body as data from pbos.intelligence_documents where organization_id=$1 and outlet_id=$2 and collection=$3';
     let args=[...scope,collection];
     if(filter!==undefined){
      if(!filter||typeof filter.field!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(filter.field)||filter.value===undefined)throw invalid();
      const value=filter.value;
      if(value!==null&&!['string','boolean','number'].includes(typeof value))throw invalid();
      if(typeof value==='number'&&(!Number.isFinite(value)||(Number.isInteger(value)&&!Number.isSafeInteger(value))))throw invalid();
      sql+=' and body -> $4::text = $5::jsonb';
      args.push(filter.field,JSON.stringify(value));
     }
     return (await client.query(sql+' order by document_id',args)).rows;
    },
    create(collection,id,body){pending.push(['insert into pbos.intelligence_documents(organization_id,outlet_id,collection,document_id,body) values ($1,$2,$3,$4,$5::jsonb)',[...key(collection,id),serialize(body)]]);},
    set(collection,id,body){pending.push(['insert into pbos.intelligence_documents(organization_id,outlet_id,collection,document_id,body) values ($1,$2,$3,$4,$5::jsonb) on conflict (organization_id,outlet_id,collection,document_id) do update set body=excluded.body,updated_at=now()',[...key(collection,id),serialize(body)]]);},
    delete(collection,id){pending.push(['delete from pbos.intelligence_documents where organization_id=$1 and outlet_id=$2 and collection=$3 and document_id=$4',key(collection,id)]);}
   };
   const result=await fn(ctx);
   for(const [sql,args] of pending)await client.query(sql,args);
   await client.query('COMMIT');return result;
  }catch(e){try{await client.query('ROLLBACK')}catch{poisoned=true;}throw e;}
  finally{client.release(poisoned);}
 }
 return Object.freeze({runTransaction,
 getDoc:(c,id)=>runTransaction(tx=>tx.get(c,id)),
 queryDocs:(c,filter)=>runTransaction(tx=>tx.list(c,filter)),
 setDoc:(c,id,data)=>runTransaction(async tx=>tx.set(c,id,data)),
 deleteDoc:(c,id)=>runTransaction(async tx=>tx.delete(c,id))
 });
}
