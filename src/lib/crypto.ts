import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

import fs from 'node:fs';
import path from 'node:path';

const ALGORITHM = 'aes-256-gcm';
const LOCAL_VAULT_KEY_PATH = path.resolve(process.cwd(), '.vault_key');

let ephemeralFallbackSecret: string | null = null;
let warnedMissingVaultSecret = false;

function getEncryptionKey(): Buffer {
  const configured = (
    process.env.CREDENTIAL_ENCRYPTION_KEY ||
    process.env.CREDENTIAL_VAULT_SECRET ||
    ''
  ).trim();

  if (configured) {
    return createHash('sha256').update(configured).digest();
  }

  // A container-local or temporary key cannot recover persisted credentials
  // after replacement. Never write or read secrets with that fallback in production.
  if (process.env.NODE_ENV === 'production') {
    throw new Error('CREDENTIAL_VAULT_SECRET_REQUIRED: configure a durable credential encryption secret');
  }

  if (!ephemeralFallbackSecret) {
    try {
      if (fs.existsSync(LOCAL_VAULT_KEY_PATH)) {
        const saved = fs.readFileSync(LOCAL_VAULT_KEY_PATH, 'utf8').trim();
        if (saved.length >= 32) {
          ephemeralFallbackSecret = saved;
        }
      }
      if (!ephemeralFallbackSecret) {
        ephemeralFallbackSecret = randomBytes(32).toString('hex');
        fs.writeFileSync(LOCAL_VAULT_KEY_PATH, ephemeralFallbackSecret, { mode: 0o600 });
      }
    } catch {
      if (!ephemeralFallbackSecret) {
        ephemeralFallbackSecret = randomBytes(32).toString('hex');
      }
    }
  }
  if (!warnedMissingVaultSecret) {
    warnedMissingVaultSecret = true;
  }
  return createHash('sha256').update(ephemeralFallbackSecret).digest();
}

export interface EncryptedCredentialRecord {
  encryptedPayload: string;
  iv: string;
  authTag: string;
}

export function encryptCredential(payload: Record<string, unknown>): EncryptedCredentialRecord {
  const key = getEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const plaintext = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    encryptedPayload: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
  };
}

export function decryptCredential<T extends Record<string, unknown>>(
  encryptedPayload: string,
  ivBase64: string,
  authTagBase64: string
): T {
  const key = getEncryptionKey();
  const iv = Buffer.from(ivBase64, 'base64');
  const authTag = Buffer.from(authTagBase64, 'base64');
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encryptedPayload, 'base64')),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString('utf8')) as T;
}
