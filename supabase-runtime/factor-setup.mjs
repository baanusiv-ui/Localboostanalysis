export function discoverTotp(data){
 if(!Array.isArray(data?.all)||!Array.isArray(data?.totp))throw Error('Factor lookup failed');
 const factors=new Map();
 for(const f of [...data.totp,...data.all.filter(f=>f?.factor_type==='totp')]){
  if(typeof f?.id!=='string'||!f.id||!['verified','unverified'].includes(f.status))throw Error('Invalid factor');
  if(!factors.has(f.id)||f.status==='verified')factors.set(f.id,{id:f.id,status:f.status});
 }
 const rows=[...factors.values()];
 return {verified:rows.filter(f=>f.status==='verified'),pending:rows.filter(f=>f.status==='unverified')};
}
// Setup is opt-in. A stale pending QR cannot be recovered from a factor ID.
// Never unenroll a factor. Recheck identity and factors before creating another.
export async function authorizeSetup(client,request=fetch){
 const s=await client.auth.getSession();
 const token=s.data?.session?.access_token;
 if(s.error||!token)throw Error('Session expired. Please sign in again.');
 const response=await request('/api/candidate/enrollment-eligibility',{
  signal:AbortSignal.timeout(12000),credentials:'omit',redirect:'error',cache:'no-store',headers:{Authorization:'Bearer '+token}
 });
 if(!response.ok||(await response.json())?.eligible!==true)throw Error('Owner setup unavailable.');
 const current=await client.auth.getSession();
 if(current.error||current.data?.session?.access_token!==token)throw Error('Session expired. Please sign in again.');
 return token;
}
export async function startSetup(client,request=fetch){
 const token=await authorizeSetup(client,request);
 const factors=await client.auth.mfa.listFactors();
 if(factors.error)throw factors.error;
 const {verified}=discoverTotp(factors.data);
 if(verified.length)return {id:verified[0].id,qr:null};
 const current=await client.auth.getSession();
 if(current.error||current.data?.session?.access_token!==token)throw Error('Session expired. Please sign in again.');
 const result=await client.auth.mfa.enroll({factorType:'totp',friendlyName:'PBOS '+crypto.randomUUID().slice(0,8)});
 const qr=result.data?.totp?.qr_code;
 if(result.error||!result.data?.id||typeof qr!=='string'||!qr.startsWith('data:image/svg+xml;')||qr.length>262144)throw Error('Owner setup unavailable.');
 return {id:result.data.id,qr};
}
