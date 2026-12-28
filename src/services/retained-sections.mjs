import {ownerAssurance} from '../security/owner-session.mjs';
import {sections} from './section-names.mjs';
export async function readSection(runtime,authorization,section){
 if(!Object.hasOwn(sections,section)||typeof section!=='string')throw Error('Unknown section');
 const a=await runtime.authorize({authorization,...runtime.scope});
 if(!a?.ok||!ownerAssurance(a)||a.role!=='OWNER'||a.organizationId!=='paanagam'||a.outletId!=='branch_valayapatty')throw Error('Access denied');
 const collections=sections[section];
 // Single statement ensures even empty results are audited. No arbitrary document
 // bodies, provider credentials, review text or customer identifiers reach the browser.
 const r=await runtime.query(`with audit as (
  insert into pbos.section_access(organization_id,outlet_id,actor,section) values($1,$2,$3,$4)
 )
 select collection,count(*)::int as records,max(updated_at) as latest
 from pbos.intelligence_documents
 where organization_id=$1 and outlet_id=$2 and collection=any($5::text[])
 group by collection order by collection`,[a.organizationId,a.outletId,a.userId,section,collections]);
 return r.rows;
}
