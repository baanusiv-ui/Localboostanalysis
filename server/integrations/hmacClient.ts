import crypto from 'node:crypto';

const seenNonces = new Set<string>();

export function signHmacRequest(
  secret: string,
  timestamp: string,
  nonce: string,
  method: string,
  path: string,
): string {
  const payload = `${timestamp}.${nonce}.${method.toUpperCase()}.${path}`;
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function verifyHmacSignature(
  secret: string,
  timestamp: string,
  nonce: string,
  method: string,
  path: string,
  signature: string,
): boolean {
  if (!nonce || seenNonces.has(nonce)) {
    return false;
  }
  const expected = signHmacRequest(secret, timestamp, nonce, method, path);
  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) {
    return false;
  }
  const valid = crypto.timingSafeEqual(sigBuf, expBuf);
  if (valid) {
    seenNonces.add(nonce);
  }
  return valid;
}
