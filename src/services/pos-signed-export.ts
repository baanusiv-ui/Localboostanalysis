import { createHash, createHmac, randomUUID } from 'node:crypto';

const SCOPE = 'paanagam-cafe:valayapatty-namakkal';
const PREFIX = '/api/v1/intelligence-export/';
type Dataset = 'handshake' | 'sales' | 'inventory';

export function signedPosExportRequest(origin: string, secret: string, dataset: Dataset, timestamp = Math.floor(Date.now()/1000), nonce = randomUUID()): {url: string; headers: Record<string,string>} {
  const base = new URL(origin);
  if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' || base.search || base.hash || !secret.trim()) throw Error('Invalid POS export configuration.');
  if (!['handshake','sales','inventory'].includes(dataset)) throw Error('Unsupported POS export.');
  const target = new URL(PREFIX + dataset, base);
  const keyId = 'pbos-pos-export-v1';
  const canonical = [String(timestamp),nonce,keyId,SCOPE,'GET',target.pathname,createHash('sha256').update('').digest('hex')].join('.');
  return {url:target.toString(),headers:{Accept:'application/json','x-timestamp':String(timestamp),'x-nonce':nonce,'x-key-id':keyId,'x-tenant-scope':SCOPE,'x-signature':createHmac('sha256',secret.trim()).update(canonical).digest('hex')}};
}

export async function probePosExport(origin: string, secret: string, request: typeof fetch = fetch) {
  const call = async (dataset: Dataset) => {
    const {url,headers} = signedPosExportRequest(origin,secret,dataset);
    return request(url,{method:'GET',headers,redirect:'error',signal:AbortSignal.timeout(6000),cache:'no-store'});
  };
  const handshake = await call('handshake');
  if (!handshake.ok) {
    await handshake.body?.cancel().catch(() => undefined);
    return {handshakeVerified:false,handshakeHttpStatus:handshake.status,salesHttpStatus:null,inventoryHttpStatus:null};
  }
  const identity = await handshake.json();
  if (identity?.status !== 'ok' || identity?.service !== 'paanagam-ai-pos' || identity?.orgId !== 'paanagam-cafe' || identity?.outletId !== 'valayapatty-namakkal' || identity?.currency !== 'INR' || identity?.monetaryUnit !== 'integer_paise' || identity?.timezone !== 'Asia/Kolkata') throw Error('Unexpected POS export identity.');
  // Keep each dataset's HTTP evidence independent even if its peer times out.
  const statusOf = async (dataset: 'sales' | 'inventory'): Promise<number | null> => {
    try {
      const response = await call(dataset);
      await response.body?.cancel().catch(() => undefined);
      return response.status;
    } catch {
      return null;
    }
  };
  const [salesHttpStatus,inventoryHttpStatus] = await Promise.all([statusOf('sales'),statusOf('inventory')]);
  // Response availability only; never infer that records are reconciled or imported.
  return {handshakeVerified:true,handshakeHttpStatus:handshake.status,salesHttpStatus,inventoryHttpStatus};
}
