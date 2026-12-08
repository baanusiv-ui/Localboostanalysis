import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import os from 'node:os';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

const PROJECT_ID = firebaseConfig.projectId;
const DATABASE_ID = firebaseConfig.firestoreDatabaseId || '(default)';
const DOCS_BASE_URL = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents`;

const ID_EPOCH_MS = 1_700_000_000_000;
let lastIdBucket = 0;
let idSeq = crypto.randomInt(0, 4096);

export function nextNumericId(): number {
  const nowBucket = Math.max(1, Date.now() - ID_EPOCH_MS);
  if (nowBucket > lastIdBucket) {
    lastIdBucket = nowBucket;
    idSeq = crypto.randomInt(0, 4096);
  } else {
    idSeq = (idSeq + 1) & 0xfff;
    if (idSeq === 0) {
      lastIdBucket += 1;
    }
  }
  return lastIdBucket * 4096 + idSeq;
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

interface CacheEntry<T> {
  value: T;
  fetchedAtMs: number;
  freshUntilMs: number;
}

const READ_CACHE_PATH = path.join(
  os.tmpdir(),
  `localboost-firestore-cache-${PROJECT_ID}-${DATABASE_ID}.json`
);
const DEFAULT_DOC_TTL_MS = 15 * 1000;
const METADATA_DOC_TTL_MS = 5 * 60 * 1000;
const DEFAULT_QUERY_TTL_MS = 15 * 1000;
const METADATA_QUERY_TTL_MS = 5 * 60 * 1000;
const QUOTA_COOLDOWN_MS = 30 * 1000;
const MAX_CACHE_ENTRIES = 600;

const docCache = new Map<string, CacheEntry<any>>();
const queryCache = new Map<string, CacheEntry<any[]>>();
const inflightDocs = new Map<string, Promise<any>>();
const inflightQueries = new Map<string, Promise<any[]>>();
let quotaCooldownUntilMs = 0;
let lastQuotaWarnAtMs = 0;
let diskFlushTimer: ReturnType<typeof setTimeout> | null = null;

function isQuotaError(err: any): boolean {
  const status = Number(err?.status || err?.code || 0);
  const msg = String(err?.message || '').toLowerCase();
  return (
    status === 429 ||
    msg.includes('429') ||
    msg.includes('quota exceeded') ||
    msg.includes('resource_exhausted')
  );
}

function getDocTtlMs(docPath: string): number {
  if (
    docPath.startsWith('users/') ||
    docPath.startsWith('organisations/') ||
    /^restaurants\/\d+$/.test(docPath)
  ) {
    return METADATA_DOC_TTL_MS;
  }
  return DEFAULT_DOC_TTL_MS;
}

function getQueryTtlMs(parentDocPath: string | null, collectionId: string): number {
  if (
    collectionId === 'organisations' ||
    collectionId === 'members' ||
    (parentDocPath === null && collectionId === 'restaurants')
  ) {
    return METADATA_QUERY_TTL_MS;
  }
  return DEFAULT_QUERY_TTL_MS;
}

function makeQueryCacheKey(
  parentDocPath: string | null,
  collectionId: string,
  filters: QueryFilter[]
): string {
  const normalizedFilters = [...filters]
    .map((f) => ({ field: f.field, op: f.op, value: f.value }))
    .sort((a, b) => a.field.localeCompare(b.field) || a.op.localeCompare(b.op));
  return `${parentDocPath || ''}/${collectionId}::${JSON.stringify(normalizedFilters)}`;
}

function hydrateReadCacheFromDisk(): void {
  try {
    if (!fs.existsSync(READ_CACHE_PATH)) return;
    const raw = fs.readFileSync(READ_CACHE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      if (parsed.docs && typeof parsed.docs === 'object') {
        for (const [k, entry] of Object.entries<any>(parsed.docs)) {
          if (entry && typeof entry.fetchedAtMs === 'number') {
            // Hydrated entries start slightly stale for normal reads (so live reads refresh when quota is available),
            // except metadata docs which stay fresh for 60s, and ALL entries serve as immediate 429 fallbacks.
            const isMeta =
              k.startsWith('users/') ||
              k.startsWith('organisations/') ||
              /^restaurants\/\d+$/.test(k);
            docCache.set(k, {
              value: entry.value,
              fetchedAtMs: entry.fetchedAtMs,
              freshUntilMs: isMeta ? Date.now() + 60 * 1000 : 0,
            });
          }
        }
      }
      if (parsed.queries && typeof parsed.queries === 'object') {
        for (const [k, entry] of Object.entries<any>(parsed.queries)) {
          if (entry && Array.isArray(entry.value) && typeof entry.fetchedAtMs === 'number') {
            const isMeta =
              k.startsWith('/organisations::') ||
              k.includes('/members::') ||
              k.startsWith('/restaurants::');
            queryCache.set(k, {
              value: entry.value,
              fetchedAtMs: entry.fetchedAtMs,
              freshUntilMs: isMeta ? Date.now() + 60 * 1000 : 0,
            });
          }
        }
      }
    }
  } catch {
    // Non-fatal: ignore corrupt or unavailable tmpdir cache
  }
}

function scheduleDiskCacheFlush(): void {
  if (diskFlushTimer) return;
  diskFlushTimer = setTimeout(() => {
    diskFlushTimer = null;
    try {
      const docsObj: Record<string, { value: any; fetchedAtMs: number }> = {};
      const queriesObj: Record<string, { value: any[]; fetchedAtMs: number }> = {};
      let docCount = 0;
      for (const [k, v] of docCache.entries()) {
        if (docCount++ >= MAX_CACHE_ENTRIES) break;
        docsObj[k] = { value: v.value, fetchedAtMs: v.fetchedAtMs };
      }
      let queryCount = 0;
      for (const [k, v] of queryCache.entries()) {
        if (queryCount++ >= MAX_CACHE_ENTRIES) break;
        queriesObj[k] = { value: v.value, fetchedAtMs: v.fetchedAtMs };
      }
      fs.writeFileSync(
        READ_CACHE_PATH,
        JSON.stringify({ updatedAt: Date.now(), docs: docsObj, queries: queriesObj }),
        'utf8'
      );
    } catch {
      // Non-fatal: ignore tmpdir write failures
    }
  }, 1500);
}

function invalidateCacheForDocPath(docPath: string): void {
  docCache.delete(docPath);
  const parts = docPath.split('/').filter(Boolean);
  if (parts.length >= 2) {
    const collectionId = parts[parts.length - 2];
    const parentDocPath = parts.slice(0, parts.length - 2).join('/');
    const prefix = `${parentDocPath}/${collectionId}::`;
    for (const key of Array.from(queryCache.keys())) {
      if (key.startsWith(prefix)) {
        queryCache.delete(key);
      }
    }
  }
  scheduleDiskCacheFlush();
}

function recordQuotaHit(context: string): void {
  const now = Date.now();
  quotaCooldownUntilMs = now + QUOTA_COOLDOWN_MS;
  if (now - lastQuotaWarnAtMs > 15_000) {
    lastQuotaWarnAtMs = now;
    console.warn(
      `[Firestore Quota Guard] HTTP 429 on ${context}; serving cached snapshots for ${Math.round(QUOTA_COOLDOWN_MS / 1000)}s.`
    );
  }
}

hydrateReadCacheFromDisk();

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
  const now = Date.now();
  const cached = docCache.get(docPath);
  if (cached && (cached.freshUntilMs > now || quotaCooldownUntilMs > now)) {
    return cached.value as T | null;
  }

  const inflight = inflightDocs.get(docPath);
  if (inflight) {
    return inflight as Promise<T | null>;
  }

  const task = (async (): Promise<T | null> => {
    try {
      const res = await fetch(`${DOCS_BASE_URL}/${docPath}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      });
      if (res.status === 404) {
        docCache.set(docPath, {
          value: null,
          fetchedAtMs: Date.now(),
          freshUntilMs: Date.now() + DEFAULT_DOC_TTL_MS,
        });
        return null;
      }
      if (!res.ok) throw await parseFirestoreError(res, `GET ${docPath}`);
      const json = await res.json();
      const doc = fromFirestoreDoc<T>(json);
      const ts = Date.now();
      docCache.set(docPath, {
        value: doc,
        fetchedAtMs: ts,
        freshUntilMs: ts + getDocTtlMs(docPath),
      });
      scheduleDiskCacheFlush();
      return doc;
    } catch (err: any) {
      if (isQuotaError(err)) {
        recordQuotaHit(`GET ${docPath}`);
        if (cached) {
          return cached.value as T | null;
        }
      }
      throw err;
    }
  })();

  inflightDocs.set(docPath, task);
  try {
    return await task;
  } finally {
    inflightDocs.delete(docPath);
  }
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
  const saved = fromFirestoreDoc<T>(json);
  invalidateCacheForDocPath(docPath);
  const ts = Date.now();
  docCache.set(docPath, {
    value: saved,
    fetchedAtMs: ts,
    freshUntilMs: ts + getDocTtlMs(docPath),
  });
  return saved;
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
  const saved = fromFirestoreDoc<T>(json);
  invalidateCacheForDocPath(docPath);
  const ts = Date.now();
  docCache.set(docPath, {
    value: saved,
    fetchedAtMs: ts,
    freshUntilMs: ts + getDocTtlMs(docPath),
  });
  return saved;
}

export async function deleteDoc(docPath: string, idToken: string): Promise<void> {
  const res = await fetch(`${DOCS_BASE_URL}/${docPath}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  if (res.status === 404) {
    invalidateCacheForDocPath(docPath);
    return;
  }
  if (!res.ok) throw await parseFirestoreError(res, `DELETE ${docPath}`);
  invalidateCacheForDocPath(docPath);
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
  const cacheKey = makeQueryCacheKey(parentDocPath, collectionId, filters);
  const now = Date.now();
  const cached = queryCache.get(cacheKey);
  if (cached && (cached.freshUntilMs > now || quotaCooldownUntilMs > now)) {
    return cached.value as T[];
  }

  const inflight = inflightQueries.get(cacheKey);
  if (inflight) {
    return inflight as Promise<T[]>;
  }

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

  const task = (async (): Promise<T[]> => {
    try {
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
      const parsed = !Array.isArray(rows)
        ? []
        : rows
            .filter((row) => row && row.document)
            .map((row) => fromFirestoreDoc<T>(row.document));

      const ts = Date.now();
      queryCache.set(cacheKey, {
        value: parsed,
        fetchedAtMs: ts,
        freshUntilMs: ts + getQueryTtlMs(parentDocPath, collectionId),
      });
      scheduleDiskCacheFlush();
      return parsed;
    } catch (err: any) {
      if (isQuotaError(err)) {
        recordQuotaHit(`QUERY ${parentDocPath || ''}/${collectionId}`);
        if (cached) {
          return cached.value as T[];
        }
      }
      throw err;
    }
  })();

  inflightQueries.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inflightQueries.delete(cacheKey);
  }
}

export async function queryCollectionWithIds<T = Record<string, any>>(
  parentDocPath: string | null,
  collectionId: string,
  filters: QueryFilter[],
  idToken: string
): Promise<Array<{ id: string; data: T }>> {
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
    .map((row) => ({
      id: String(row.document.name || '').split('/').pop() || '',
      data: fromFirestoreDoc<T>(row.document),
    }));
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

export async function beginTransactionRest(
  idToken: string,
  readOnly = false
): Promise<string> {
  const dbRoot = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents`;
  const res = await fetch(`${dbRoot}:beginTransaction`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(
      readOnly ? { options: { readOnly: {} } } : { options: { readWrite: {} } }
    ),
  });
  if (!res.ok) throw await parseFirestoreError(res, 'BEGIN_TRANSACTION');
  const json: any = await res.json();
  if (!json?.transaction) {
    throw new Error('Firestore beginTransaction returned no transaction token.');
  }
  return String(json.transaction);
}

/** Transaction reads must bypass caches and carry the same transaction selector as commit. */
export async function getTransactionDocRest<T>(docPath: string, idToken: string, transaction: string): Promise<T | null> {
  const res = await fetch(`${DOCS_BASE_URL}/${docPath}?transaction=${encodeURIComponent(transaction)}`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw await parseFirestoreError(res, 'TRANSACTION_GET');
  return fromFirestoreDoc<T>(await res.json());
}

export async function queryTransactionCollectionRest<T>(
  collectionId: string,
  filter:
    | { field: string; value: unknown }
    | Array<{ field: string; value: unknown }>
    | undefined,
  idToken: string,
  transaction: string
): Promise<Array<{ id: string; data: T }>> {
  const structuredQuery: Record<string, unknown> = { from: [{ collectionId }] };
  const filters = Array.isArray(filter) ? filter : filter ? [filter] : [];
  if (filters.length === 1) {
    structuredQuery.where = {
      fieldFilter: {
        field: { fieldPath: filters[0].field },
        op: 'EQUAL',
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
            op: 'EQUAL',
            value: toFirestoreValue(f.value),
          },
        })),
      },
    };
  }
  const res = await fetch(`${DOCS_BASE_URL}:runQuery`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ transaction, structuredQuery }),
  });
  if (!res.ok) throw await parseFirestoreError(res, 'TRANSACTION_QUERY');
  const rows: any = await res.json();
  return Array.isArray(rows)
    ? rows
        .filter((row: any) => row && row.document)
        .map((row: any) => ({
          id: String(row.document.name || '').split('/').pop() || '',
          data: fromFirestoreDoc<T>(row.document),
        }))
    : [];
}

export interface RestCommitWrite {
  type: 'set' | 'delete';
  docPath: string;
  data?: Record<string, unknown>;
  currentExists?: boolean;
}

export async function commitTransactionRest(
  transactionId: string,
  writes: RestCommitWrite[],
  idToken: string
): Promise<void> {
  // Firestore rejects multiple writes to the same document in a single commit.
  const dedupedByPath = new Map<string, RestCommitWrite>();
  for (const w of writes) {
    const prev = dedupedByPath.get(w.docPath);
    if (prev && prev.currentExists === false && w.type === 'set') {
      dedupedByPath.set(w.docPath, { ...w, currentExists: false });
    } else {
      dedupedByPath.set(w.docPath, w);
    }
  }
  const finalWrites = Array.from(dedupedByPath.values());

  const docNamePrefix = `projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents`;
  const formattedWrites = finalWrites.map((w) => {
    const name = `${docNamePrefix}/${w.docPath}`;
    if (w.type === 'delete') {
      return { delete: name };
    }
    const writeObj: Record<string, any> = {
      update: {
        name,
        fields: toFirestoreFields(w.data || {}),
      },
    };
    if (typeof w.currentExists === 'boolean') {
      writeObj.currentDocument = { exists: w.currentExists };
    }
    return writeObj;
  });

  const res = await fetch(`${DOCS_BASE_URL}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      transaction: transactionId,
      writes: formattedWrites,
    }),
  });
  if (!res.ok) throw await parseFirestoreError(res, 'COMMIT_TRANSACTION');
  for (const w of finalWrites) {
    invalidateCacheForDocPath(w.docPath);
  }
}

export async function rollbackTransactionRest(
  transactionId: string,
  idToken: string
): Promise<void> {
  try {
    await fetch(`${DOCS_BASE_URL}:rollback`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ transaction: transactionId }),
    });
  } catch {
    // Best-effort rollback cleanup
  }
}

export function getFirestoreTargetInfo() {
  return {
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
  };
}
