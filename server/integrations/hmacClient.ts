import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface PersistentNonceStore {
  hasOrInsert(nonce: string, expiresAtMs: number): boolean;
}

export class FileNonceStore implements PersistentNonceStore {
  constructor(private readonly filePath: string) {}

  hasOrInsert(nonce: string, expiresAtMs: number): boolean {
    const now = Date.now();
    let records: Record<string, number> = {};
    if (fs.existsSync(this.filePath)) {
      try {
        records = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Record<string, number>;
      } catch {
        records = {};
      }
    }

    // Prune expired nonces
    for (const [k, exp] of Object.entries(records)) {
      if (exp <= now) {
        delete records[k];
      }
    }

    if (records[nonce] !== undefined) {
      return false; // Replay detected
    }

    records[nonce] = expiresAtMs;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(records), 'utf8');
    return true;
  }
}

const defaultNonceStore = new FileNonceStore(
  path.resolve(process.cwd(), '.paanagam-nonces.json'),
);

export function hashBodySha256(body: string): string {
  return crypto.createHash('sha256').update(body).digest('hex');
}

export function signHmacRequest(
  secret: string,
  timestamp: string,
  nonce: string,
  method: string,
  reqPath: string,
  keyId = 'default',
  tenantScope = 'paanagam-cafe:valayapatty-namakkal',
  bodyHash = hashBodySha256(''),
): string {
  const payload = `${timestamp}.${nonce}.${keyId}.${tenantScope}.${method.toUpperCase()}.${reqPath}.${bodyHash}`;
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function verifyHmacSignature(
  secret: string,
  timestamp: string,
  nonce: string,
  method: string,
  reqPath: string,
  signature: string,
  options?: {
    keyId?: string;
    tenantScope?: string;
    body?: string;
    maxSkewSeconds?: number;
    nowSeconds?: number;
    nonceStore?: PersistentNonceStore;
  },
): boolean {
  if (!nonce) return false;

  const tsNum = Number(timestamp);
  const nowSec = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  const maxSkew = options?.maxSkewSeconds ?? 300;
  if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > maxSkew) {
    return false;
  }

  const bodyHash = hashBodySha256(options?.body ?? '');
  const expected = signHmacRequest(
    secret,
    timestamp,
    nonce,
    method,
    reqPath,
    options?.keyId ?? 'default',
    options?.tenantScope ?? 'paanagam-cafe:valayapatty-namakkal',
    bodyHash,
  );

  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }

  const store = options?.nonceStore ?? defaultNonceStore;
  return store.hasOrInsert(nonce, (nowSec + maxSkew) * 1000);
}
