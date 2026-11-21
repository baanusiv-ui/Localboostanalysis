import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import os from 'node:os';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

const PROJECT_ID = firebaseConfig.projectId;
const DATABASE_ID = firebaseConfig.firestoreDatabaseId || '(default)';
const DOCS_BASE_URL = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents`;

let idSeq = 0;
export function nextNumericId(): number {
  idSeq = (idSeq + 1) % 100;
  return Date.now() * 100 + idSeq;
}

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

export function toFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { nullValue: null };
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (val instanceof Date) {
    return { stringValue: val.toISOString() };
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return { arrayValue: {} };
    return { arrayValue: { values: val.map((item) => toFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return Object.keys(fields).length > 0 ? { mapValue: { fields } } : { mapValue: {} };
  }
  return { stringValue: String(val) };
}

export function fromFirestoreValue(val: any): any {
  if (!val || typeof val !== 'object') return null;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return String(val.stringValue);
  if ('timestampValue' in val) return String(val.timestampValue);
  if ('arrayValue' in val) {
    const values = val.arrayValue?.values;
    return Array.isArray(values) ? values.map(fromFirestoreValue) : [];
  }
  if ('mapValue' in val) {
    const fields = val.mapValue?.fields || {};
    const obj: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      obj[k] = fromFirestoreValue(v);
    }
    return obj;
  }
  return null;
}

export function toFirestoreFields(data: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
    }
  }
  return fields;
}

export function fromFirestoreDoc<T = Record<string, any>>(doc: {
  name?: string;
  fields?: Record<string, any>;
}): T {
  const fields = doc.fields || {};
  const result: Record<string, any> = {};
  for (const [k, v] of Object.entries(fields)) {
    result[k] = fromFirestoreValue(v);
  }
  return result as T;
}

async function parseFirestoreError(res: Response, context: string): Promise<Error> {
  const text = await res.text().catch(() => '');
  let message = `Firestore ${context} failed (HTTP ${res.status})`;
  try {
    const parsed = JSON.parse(text);
    const errMsg = parsed?.error?.message || parsed?.[0]?.error?.message;
    if (errMsg) message = `${message}: ${errMsg}`;
  } catch {
    if (text) message = `${message}: ${text.slice(0, 200)}`;
  }
  const err: any = new Error(message);
  err.status = res.status;
  return err;
}

export async function getDoc<T = Record<string, any>>(
  docPath: string,
  idToken: string
): Promise<T | null> {
  const res = await fetch(`${DOCS_BASE_URL}/${docPath}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw await parseFirestoreError(res, `GET ${docPath}`);
  const json = await res.json();
  return fromFirestoreDoc<T>(json);
}

export async function setDoc<T extends Record<string, any>>(
  docPath: string,
  data: T,
  idToken: string
): Promise<T> {
  const res = await fetch(`${DOCS_BASE_URL}/${docPath}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fields: toFirestoreFields(data),
    }),
  });
  if (!res.ok) throw await parseFirestoreError(res, `SET ${docPath}`);
  const json = await res.json();
  return fromFirestoreDoc<T>(json);
}

export async function patchDoc<T = Record<string, any>>(
  docPath: string,
  partialData: Record<string, any>,
  idToken: string
): Promise<T> {
  const cleanEntries = Object.entries(partialData).filter(([, v]) => v !== undefined);
  if (cleanEntries.length === 0) {
    const existing = await getDoc<T>(docPath, idToken);
    if (!existing) throw new Error(`Document not found at ${docPath}`);
    return existing;
  }

  const params = new URLSearchParams();
  params.set('currentDocument.exists', 'true');
  for (const [key] of cleanEntries) {
    params.append('updateMask.fieldPaths', key);
  }

  const cleanObj = Object.fromEntries(cleanEntries);
  const res = await fetch(`${DOCS_BASE_URL}/${docPath}?${params.toString()}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fields: toFirestoreFields(cleanObj),
    }),
  });
  if (!res.ok) throw await parseFirestoreError(res, `PATCH ${docPath}`);
  const json = await res.json();
  return fromFirestoreDoc<T>(json);
}

export async function deleteDoc(docPath: string, idToken: string): Promise<void> {
  const res = await fetch(`${DOCS_BASE_URL}/${docPath}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  if (res.status === 404) return;
  if (!res.ok) throw await parseFirestoreError(res, `DELETE ${docPath}`);
}

export interface QueryFilter {
  field: string;
  op: 'EQUAL' | 'GREATER_THAN' | 'LESS_THAN' | 'GREATER_THAN_OR_EQUAL' | 'LESS_THAN_OR_EQUAL';
  value: unknown;
}

export async function queryCollection<T = Record<string, any>>(
  parentDocPath: string | null,
  collectionId: string,
  filters: QueryFilter[],
  idToken: string
): Promise<T[]> {
  const targetUrl = parentDocPath
    ? `${DOCS_BASE_URL}/${parentDocPath}:runQuery`
    : `${DOCS_BASE_URL}:runQuery`;

  const structuredQuery: Record<string, any> = {
    from: [{ collectionId }],
  };

  if (filters.length === 1) {
    structuredQuery.where = {
      fieldFilter: {
        field: { fieldPath: filters[0].field },
        op: filters[0].op,
        value: toFirestoreValue(filters[0].value),
      },
    };
  } else if (filters.length > 1) {
    structuredQuery.where = {
      compositeFilter: {
        op: 'AND',
        filters: filters.map((f) => ({
          fieldFilter: {
            field: { fieldPath: f.field },
            op: f.op,
            value: toFirestoreValue(f.value),
          },
        })),
      },
    };
  }

  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ structuredQuery }),
  });

  if (!res.ok) {
    throw await parseFirestoreError(res, `QUERY ${parentDocPath || ''}/${collectionId}`);
  }

  const rows: any[] = await res.json();
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row) => row && row.document)
    .map((row) => fromFirestoreDoc<T>(row.document));
}

// Media storage helper so generated AI images never exceed Firestore's 1 MB doc limit
const MEDIA_DIR = path.join(os.tmpdir(), 'localboost-media');
const memoryMediaCache = new Map<string, { buffer: Buffer; mimeType: string }>();

export function saveGeneratedMedia(base64DataUrl: string): string {
  const match = base64DataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    return base64DataUrl;
  }
  const mimeType = match[1] || 'image/png';
  let ext = 'png';
  if (mimeType.includes('jpeg') || mimeType.includes('jpg')) ext = 'jpg';
  else if (mimeType.includes('webp')) ext = 'webp';
  else if (mimeType.includes('gif')) ext = 'gif';

  const buffer = Buffer.from(match[2], 'base64');
  const mediaId = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;

  memoryMediaCache.set(mediaId, { buffer, mimeType });
  try {
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
    fs.writeFileSync(path.join(MEDIA_DIR, mediaId), buffer);
  } catch (err) {
    console.warn('Could not write media cache to tmpdir:', err);
  }
  return `/api/media/${mediaId}`;
}

export function loadGeneratedMedia(mediaId: string): { buffer: Buffer; mimeType: string } | null {
  const safeId = path.basename(mediaId);
  const cached = memoryMediaCache.get(safeId);
  if (cached) return cached;

  const fullPath = path.join(MEDIA_DIR, safeId);
  if (fs.existsSync(fullPath)) {
    const buffer = fs.readFileSync(fullPath);
    let mimeType = 'image/png';
    if (safeId.endsWith('.jpg') || safeId.endsWith('.jpeg')) mimeType = 'image/jpeg';
    else if (safeId.endsWith('.webp')) mimeType = 'image/webp';
    else if (safeId.endsWith('.gif')) mimeType = 'image/gif';

    memoryMediaCache.set(safeId, { buffer, mimeType });
    return { buffer, mimeType };
  }
  return null;
}

export function getFirestoreTargetInfo() {
  return {
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
  };
}
