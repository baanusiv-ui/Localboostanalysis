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

const noStore = (r: Response) => /(?:^|,)\s*no-store(?:\s*,|$)/i.test(r.headers.get('cache-control') ?? '');
async function readContractJson(response: Response): Promise<any> {
  if (!response.body || !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel().catch(() => undefined);
    throw Error('Unexpected POS response type.');
  }
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 65536) throw Error('POS diagnostic response too large.');
      chunks.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
export async function probePosExport(origin: string, secret: string, request: typeof fetch = fetch) {
  const call = async (dataset: Dataset) => {
    const {url,headers} = signedPosExportRequest(origin,secret,dataset);
    return request(url,{method:'GET',headers,redirect:'error',signal:AbortSignal.timeout(6000),cache:'no-store'});
  };
  const handshake = await call('handshake');
  const unavailable = {handshakeVerified:false,handshakeHttpStatus:handshake.status,salesHttpStatus:null,inventoryHttpStatus:null,salesUnavailableVerified:false,inventoryUnavailableVerified:false,replayProtection:'unverified',authoritativeExportsVerified:false};
  if (handshake.status !== 200 || !noStore(handshake)) {
    await handshake.body?.cancel().catch(() => undefined);
    return unavailable;
  }
  const identity = await readContractJson(handshake);
  if (identity?.status !== 'ok' || identity?.service !== 'paanagam-ai-pos' || identity?.orgId !== 'paanagam-cafe' || identity?.outletId !== 'valayapatty-namakkal' || identity?.currency !== 'INR' || identity?.monetaryUnit !== 'integer_paise' || identity?.timezone !== 'Asia/Kolkata' || identity?.readOnly !== true || identity?.exportContractVersion !== 1 || identity?.authentication?.scheme !== 'HMAC-SHA256' || identity?.authentication?.keyId !== 'pbos-pos-export-v1' || identity?.authentication?.timestampToleranceSeconds !== 300) throw Error('Unexpected POS export identity or contract.');
  // Preserve transport status even when the declared unavailable contract is invalid.
  const statusOf = async (dataset: 'sales' | 'inventory') => {
    let httpStatus: number | null = null;
    try {
      const response = await call(dataset);
      httpStatus = response.status;
      const capability = identity[dataset + 'Export'];
      if (httpStatus === 503 && noStore(response) && capability?.status === 'unavailable' && capability?.authoritative === false) {
        const body = await readContractJson(response);
        return {httpStatus,unavailableVerified:body?.status === 'unavailable' && body?.dataset === dataset};
      }
      await response.body?.cancel().catch(() => undefined);
    } catch { /* HTTP status is evidence, not record validation. */ }
    return {httpStatus,unavailableVerified:false};
  };
  const [sales,inventory] = await Promise.all([statusOf('sales'),statusOf('inventory')]);
  // A reported mode is not proof that the deployed store rejects cross-instance replays.
  const replayMode=identity.authentication.replayProtection;
  const replayProtection=replayMode==='firestore_atomic'?'firestore_atomic':replayMode==='instance_local'?'instance_local':'unverified';
  // V1 has no approved authoritative payload schema. Never certify 200 as usable data.
  return {handshakeVerified:true,handshakeHttpStatus:handshake.status,salesHttpStatus:sales.httpStatus,inventoryHttpStatus:inventory.httpStatus,salesUnavailableVerified:sales.unavailableVerified,inventoryUnavailableVerified:inventory.unavailableVerified,replayProtection,authoritativeExportsVerified:false};
}
