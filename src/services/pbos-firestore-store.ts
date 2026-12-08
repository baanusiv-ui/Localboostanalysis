/**
 * Paanagam Business OS (PBOS) — Authoritative Transactional Firestore Persistence Layer
 *
 * Replaces ephemeral `.data/pbos-store.json` with atomic Firestore persistence targeting:
 *   Firebase project:  gen-lang-client-0958063085
 *   Firestore DB:      ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7
 *
 * Design Guarantees:
 *   1. Production operations ALWAYS read/write Firestore atomically and fail loudly on write errors.
 *   2. NEVER silently falls back to `.data/pbos-store.json` or empty defaults in production.
 *   3. Isolated in-memory adapter is allowed ONLY when PBOS_ALLOW_IN_MEMORY_STORE=1 or explicitly
 *      injected by automated tests.
 *   4. AES-256-GCM encrypted offline recovery buffer exists strictly for offline POS queue capture.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DocumentData, Transaction, Firestore, Timestamp } from 'firebase-admin/firestore';
import { FIRESTORE_TARGET_CONFIG, getMasterFirestore } from '../lib/firebase-admin.ts';
import {
  beginTransactionRest,
  commitTransactionRest,
  deleteDoc as deleteDocRest,
  getDoc as getDocRest,
  queryCollectionWithIds as queryCollectionWithIdsRest,
  rollbackTransactionRest,
  setDoc as setDocRest,
  getTransactionDocRest,
  queryTransactionCollectionRest,
  type QueryFilter,
  type RestCommitWrite,
} from '../db/firestore-rest.ts';

export const PBOS_FIRESTORE_COLLECTIONS = {
  cashierShifts: 'pbos_cashier_shifts',
  pettyCashEntries: 'pbos_petty_cash_entries',
  bankSettlements: 'pbos_bank_settlements',
  // Compatibility names address the same canonical shift records and active pointers.
  shifts: 'pbos_cashier_shifts',
  activeShifts: 'pbos_cashier_shifts',
  pettyExpenses: 'pbosPettyExpenses',
  dailyExpenses: 'pbosDailyExpenses',
  investments: 'pbosInvestments',
  fixedAssets: 'pbosFixedAssets',
  capitalActions: 'pbosCapitalActions',
  capitalTerms: 'pbosCapitalTerms',
  receiptIntents: 'pbosReceiptIntents',
  receiptProviderEvents: 'pbosReceiptProviderEvents',
  heldBills: 'pbosHeldBills',
  creditNotes: 'pbosCreditNotes',
  journalEntries: 'pbosJournalEntries',
  gstRegisters: 'pbosGstRegisters',
  receiptCounters: 'pbosReceiptCounters',
  posSettings: 'pbosPosSettings',
  stockMovements: 'pbosStockMovements',
  bankTransactions: 'pbosBankTransactions',
  bankMatches: 'pbosBankMatches',
  bankAccounts: 'pbosBankAccounts',
  bills: 'pbosBills',
  orders: 'pbosOrders',
  inventory: 'pbosInventory',
  procurementAlerts: 'pbosProcurementAlerts',
  purchases: 'pbosPurchases',
  recipes: 'pbosRecipes',
  sops: 'pbosSops',
  shiftClosings: 'pbosShiftClosings',
  loyaltyCustomers: 'pbosLoyaltyCustomers',
  winBackRecommendations: 'pbosWinBackRecommendations',
  reviews: 'pbosReviews',
  receiptDeliveries: 'pbosReceiptDeliveries',
  internalEvents: 'pbosInternalEvents',
  idempotency: 'pbosIdempotency',
  failedEventRetries: 'pbosFailedEventRetries',
  reconciliations: 'pbosReconciliations',
  menuCatalog: 'pbosMenuCatalog',
  analytics: 'pbosAnalytics',
  outlets: 'pbosOutlets',
  migrationBackups: 'pbosMigrationBackups',
  migrationRuns: 'pbosMigrationRuns',
  migrationCheckpoints: 'pbosMigrationCheckpoints',
  migrationConflicts: 'pbosMigrationConflicts',
  trainingChecklists: 'pbosTrainingChecklists',
  recipeMedia: 'pbosRecipeMedia',
  offers: 'pbosOffers',
  pettyCashExpenses: 'pbosPettyCashExpenses',
  accounts: 'pbosAccounts',
  growthConfig: 'pbosGrowthConfig',
  growthAudits: 'pbosGrowthAudits',
  growthRecommendations: 'pbosGrowthRecommendations',
  growthContentQueue: 'pbosGrowthContentQueue',
  growthAlerts: 'pbosGrowthAlerts',
  makeConfig: 'pbosMakeConfig',
  makeJobs: 'pbosMakeJobs',
  makeAnalytics: 'pbosMakeAnalytics',
  marketingSkills: 'pbosMarketingSkills',
  skillVersions: 'pbosSkillVersions',
  skillExecutions: 'pbosSkillExecutions',
  brandKnowledge: 'pbosBrandKnowledge',
  marketingContent: 'pbosMarketingContent',
  contentCalendar: 'pbosContentCalendar',
  marketingCampaigns: 'pbosMarketingCampaigns',
  creativeAssets: 'pbosCreativeAssets',
  marketingApprovals: 'pbosMarketingApprovals',
  automationJobs: 'pbosAutomationJobs',
  automationRuns: 'pbosAutomationRuns',
  marketingOutbox: 'pbosMarketingOutbox',
  deliveryEvents: 'pbosDeliveryEvents',
  marketingMetrics: 'pbosMarketingMetrics',
  competitorSnapshots: 'pbosCompetitorSnapshots',
  sentimentInsights: 'pbosSentimentInsights',
  loyaltyRecommendations: 'pbosLoyaltyRecommendations',
  seoGeoReports: 'pbosSeoGeoReports',
  marketingAuditLogs: 'pbosMarketingAuditLogs',
  integrationStatus: 'pbosIntegrationStatus',
  aiUsage: 'pbosAiUsage',
} as const;

export type PbosCollectionName =
  (typeof PBOS_FIRESTORE_COLLECTIONS)[keyof typeof PBOS_FIRESTORE_COLLECTIONS];

export class PbosPersistenceError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  constructor(code: string, message: string, statusCode = 503) {
    super(message);
    this.name = 'PbosPersistenceError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface PbosStoredDoc<T = Record<string, any>> {
  id: string;
  data: T;
}

export interface PbosTransactionContext {
  get<T = Record<string, any>>(collection: string, id: string): Promise<T | null>;
  list<T = Record<string, any>>(
    collection: string,
    filter?: { field: string; value: unknown }
  ): Promise<PbosStoredDoc<T>[]>;
  create<T extends Record<string, any>>(collection: string, id: string, data: T): void;
  set<T extends Record<string, any>>(collection: string, id: string, data: T): void;
  delete(collection: string, id: string): void;
}

export interface PbosPersistenceAdapter {
  readonly driverName: 'firestore_admin' | 'firestore_rest' | 'test_in_memory';
  readonly targetProjectId: string;
  readonly targetDatabaseId: string;
  getDoc<T = Record<string, any>>(collection: string, id: string): Promise<T | null>;
  queryDocs<T = Record<string, any>>(
    collection: string,
    filter?: { field: string; value: unknown }
  ): Promise<PbosStoredDoc<T>[]>;
  setDoc<T extends Record<string, any>>(collection: string, id: string, data: T): Promise<void>;
  deleteDoc(collection: string, id: string): Promise<void>;
  runTransaction<T>(fn: (tx: PbosTransactionContext) => Promise<T>): Promise<T>;
}

/**
 * Strips undefined values cleanly because Firestore rejects `undefined` property values.
 */
export function sanitizeForFirestore<T>(input: T): T {
  if (input === null || input === undefined) return null as unknown as T;
  if (Array.isArray(input)) {
    return input.map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (input instanceof Date) {
    return input.toISOString() as unknown as T;
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = sanitizeForFirestore(v);
      }
    }
    return out as T;
  }
  return input;
}

function sanitizeDocId(rawId: string): string {
  const cleaned = String(rawId || '').trim().replace(/[^a-zA-Z0-9_.:-]/g, '_');
  if (!cleaned) throw new PbosPersistenceError('INVALID_DOC_ID', 'Firestore document ID cannot be empty.', 400);
  return cleaned.slice(0, 128);
}

/**
 * Authoritative Firebase Admin SDK transactional adapter targeting gen-lang-client-0958063085 / ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7.
 */
export function createFirestoreAdminPbosAdapter(db: Firestore = getMasterFirestore()): PbosPersistenceAdapter {

  return {
    driverName: 'firestore_admin',
    targetProjectId: FIRESTORE_TARGET_CONFIG.projectId,
    targetDatabaseId: FIRESTORE_TARGET_CONFIG.databaseId,

    async getDoc<T = Record<string, any>>(collection: string, id: string): Promise<T | null> {
      try {
        const snap = await db.collection(collection).doc(sanitizeDocId(id)).get();
        return snap.exists ? (snap.data() as T) : null;
      } catch (err: any) {
        throw new PbosPersistenceError(
          String(err?.code || 'FIRESTORE_READ_FAILED'),
          `Firestore read failed (${collection}/${id}): ${err?.message || err}`
        );
      }
    },

    async queryDocs<T = Record<string, any>>(
      collection: string,
      filter?: { field: string; value: unknown }
    ): Promise<PbosStoredDoc<T>[]> {
      try {
        const ref = db.collection(collection);
        const snap = filter
          ? await ref.where(filter.field, '==', filter.value).get()
          : await ref.get();
        return snap.docs.map((d) => ({
          id: d.id,
          data: d.data() as T,
        }));
      } catch (err: any) {
        throw new PbosPersistenceError(
          String(err?.code || 'FIRESTORE_QUERY_FAILED'),
          `Firestore query failed (${collection}): ${err?.message || err}`
        );
      }
    },

    async setDoc<T extends Record<string, any>>(collection: string, id: string, data: T): Promise<void> {
      try {
        await db
          .collection(collection)
          .doc(sanitizeDocId(id))
          .set(sanitizeForFirestore(data) as DocumentData);
      } catch (err: any) {
        throw new PbosPersistenceError(
          String(err?.code || 'FIRESTORE_WRITE_FAILED'),
          `Firestore write failed (${collection}/${id}): ${err?.message || err}`
        );
      }
    },

    async deleteDoc(collection: string, id: string): Promise<void> {
      try {
        await db.collection(collection).doc(sanitizeDocId(id)).delete();
      } catch (err: any) {
        throw new PbosPersistenceError(
          String(err?.code || 'FIRESTORE_DELETE_FAILED'),
          `Firestore delete failed (${collection}/${id}): ${err?.message || err}`
        );
      }
    },

    async runTransaction<T>(fn: (tx: PbosTransactionContext) => Promise<T>): Promise<T> {
      try {
        const execute = () => db.runTransaction(async (fsTx: Transaction) => {
          // Firestore requires every read before the first write. Workflow code stages
          // changes interspersed with reads, so flush writes only after fn resolves.
          const pendingWrites: Array<() => void> = [];
          const recordVersions = new Map<string, Timestamp>();
          const ctx: PbosTransactionContext = {
            async get<D = Record<string, any>>(collection: string, id: string): Promise<D | null> {
              const snap = await fsTx.get(db.collection(collection).doc(sanitizeDocId(id)));
              if ([PBOS_FIRESTORE_COLLECTIONS.shifts, PBOS_FIRESTORE_COLLECTIONS.investments, PBOS_FIRESTORE_COLLECTIONS.fixedAssets].includes(collection as any) && snap.exists && snap.updateTime) recordVersions.set(`${collection}/${id}`, snap.updateTime);
              return snap.exists ? (snap.data() as D) : null;
            },
            async list<D = Record<string, any>>(
              collection: string,
              filter?: { field: string; value: unknown }
            ): Promise<PbosStoredDoc<D>[]> {
              const base = db.collection(collection);
              const q = filter ? base.where(filter.field, '==', filter.value) : base;
              const snap = await fsTx.get(q);
              return snap.docs.map((d) => ({ id: d.id, data: d.data() as D }));
            },
            create<D extends Record<string, any>>(collection: string, id: string, data: D): void {
              pendingWrites.push(() => { fsTx.create(
                db.collection(collection).doc(sanitizeDocId(id)),
                sanitizeForFirestore(data) as DocumentData
              ); });
            },
            set<D extends Record<string, any>>(collection: string, id: string, data: D): void {
              const version = recordVersions.get(`${collection}/${id}`);
              if (version) {
                // Financial transitions must not overwrite a concurrent close, recovery or asset posting.
                // Services carry forward the full record; update adds an explicit durable CAS.
                pendingWrites.push(() => { fsTx.update(db.collection(collection).doc(sanitizeDocId(id)),
                  sanitizeForFirestore(data) as DocumentData, { lastUpdateTime: version }); });
                return;
              }
              pendingWrites.push(() => { fsTx.set(
                db.collection(collection).doc(sanitizeDocId(id)),
                sanitizeForFirestore(data) as DocumentData
              ); });
            },
            delete(collection: string, id: string): void {
              pendingWrites.push(() => { fsTx.delete(db.collection(collection).doc(sanitizeDocId(id))); });
            },
          };
          const result = await fn(ctx);
          pendingWrites.forEach((write) => write());
          return result;
        });
        for (let attempt = 0; ; attempt++) {
          try { return await execute(); }
          catch (err: any) {
            // A failed write precondition commits nothing. Re-read the business state rather than
            // replaying staged writes; business conflicts are not retried here.
            if (attempt >= 4 || err instanceof PbosPersistenceError || err?.code !== 9) throw err;
          }
        }
      } catch (err: any) {
        if (err instanceof PbosPersistenceError) throw err;
        throw new PbosPersistenceError(
          String(err?.code || 'FIRESTORE_TX_FAILED'),
          `Firestore transaction failed: ${err?.message || err}`
        );
      }
    },
  };
}

export interface PbosVerifiedTokenScope {
  ownerUid: string;
  organisationId?: number;
}

const VERIFIED_TOKEN_SCOPE_TTL_MS = 10 * 60 * 1000;
const verifiedTokenScopeRegistry = new Map<
  string,
  PbosVerifiedTokenScope & { expiresAtMs: number }
>();

export function registerVerifiedTokenScope(
  idToken: string,
  scope: PbosVerifiedTokenScope
): void {
  if (!idToken || !scope.ownerUid) return;
  const now = Date.now();
  if (verifiedTokenScopeRegistry.size > 500) {
    for (const [k, v] of verifiedTokenScopeRegistry.entries()) {
      if (v.expiresAtMs <= now) verifiedTokenScopeRegistry.delete(k);
    }
  }
  verifiedTokenScopeRegistry.set(idToken, {
    ownerUid: scope.ownerUid,
    organisationId: scope.organisationId,
    expiresAtMs: now + VERIFIED_TOKEN_SCOPE_TTL_MS,
  });
}

export function getVerifiedTokenScope(idToken?: string): PbosVerifiedTokenScope | null {
  if (!idToken) return null;
  const entry = verifiedTokenScopeRegistry.get(idToken);
  if (!entry) return null;
  if (entry.expiresAtMs <= Date.now()) {
    verifiedTokenScopeRegistry.delete(idToken);
    return null;
  }
  return { ownerUid: entry.ownerUid, organisationId: entry.organisationId };
}

/**
 * Authenticated user-token REST transactional adapter governed strictly by firestore.rules.
 * Stamps verified tenant ownership (`ownerUid` & `organisationId`) on writes and enforces
 * `ownerUid == request.auth.uid` filters on queries so Starter Tier projects operate without Admin IAM.
 */
export function createFirestoreRestPbosAdapter(
  idToken: string,
  explicitScope?: PbosVerifiedTokenScope | null
): PbosPersistenceAdapter {
  const scope = explicitScope || getVerifiedTokenScope(idToken);

  const attachTenantScope = <T extends Record<string, any>>(data: T): T => {
    const sanitized = sanitizeForFirestore(data) as Record<string, any>;
    if (scope?.ownerUid && !sanitized.ownerUid) {
      sanitized.ownerUid = scope.ownerUid;
    }
    if (
      scope?.organisationId &&
      Number.isInteger(scope.organisationId) &&
      scope.organisationId > 0 &&
      !sanitized.organisationId
    ) {
      sanitized.organisationId = scope.organisationId;
    }
    return sanitized as T;
  };

  const buildScopedFilters = (filter?: { field: string; value: unknown }): QueryFilter[] => {
    const filters: QueryFilter[] = [];
    if (scope?.ownerUid) {
      filters.push({ field: 'ownerUid', op: 'EQUAL', value: scope.ownerUid });
    }
    if (filter && filter.field !== 'ownerUid') {
      filters.push({ field: filter.field, op: 'EQUAL', value: filter.value });
    }
    return filters;
  };

  const wrapRestError = (err: any, fallbackCode: string, context: string): PbosPersistenceError => {
    if (err instanceof PbosPersistenceError) return err;
    const status = Number(err?.status) || 503;
    return new PbosPersistenceError(
      String(err?.code || fallbackCode),
      `${context}: ${err?.message || err}`,
      status
    );
  };

  return {
    driverName: 'firestore_rest',
    targetProjectId: FIRESTORE_TARGET_CONFIG.projectId,
    targetDatabaseId: FIRESTORE_TARGET_CONFIG.databaseId,

    async getDoc<T = Record<string, any>>(collection: string, id: string): Promise<T | null> {
      try {
        return await getDocRest<T>(`${collection}/${sanitizeDocId(id)}`, idToken);
      } catch (err: any) {
        throw wrapRestError(err, 'FIRESTORE_REST_READ_FAILED', `Firestore read failed (${collection}/${id})`);
      }
    },

    async queryDocs<T = Record<string, any>>(
      collection: string,
      filter?: { field: string; value: unknown }
    ): Promise<PbosStoredDoc<T>[]> {
      try {
        const filters = buildScopedFilters(filter);
        return await queryCollectionWithIdsRest<T>(null, collection, filters, idToken);
      } catch (err: any) {
        throw wrapRestError(err, 'FIRESTORE_REST_QUERY_FAILED', `Firestore query failed (${collection})`);
      }
    },

    async setDoc<T extends Record<string, any>>(collection: string, id: string, data: T): Promise<void> {
      try {
        await setDocRest(`${collection}/${sanitizeDocId(id)}`, attachTenantScope(data), idToken);
      } catch (err: any) {
        throw wrapRestError(err, 'FIRESTORE_REST_WRITE_FAILED', `Firestore write failed (${collection}/${id})`);
      }
    },

    async deleteDoc(collection: string, id: string): Promise<void> {
      try {
        await deleteDocRest(`${collection}/${sanitizeDocId(id)}`, idToken);
      } catch (err: any) {
        throw wrapRestError(err, 'FIRESTORE_REST_DELETE_FAILED', `Firestore delete failed (${collection}/${id})`);
      }
    },

    async runTransaction<T>(fn: (tx: PbosTransactionContext) => Promise<T>): Promise<T> {
      let txToken: string;
      try {
        txToken = await beginTransactionRest(idToken, false);
      } catch (err: any) {
        throw wrapRestError(err, 'FIRESTORE_REST_TX_BEGIN_FAILED', 'Firestore transaction begin failed');
      }
      const writes: RestCommitWrite[] = [];
      try {
        const ctx: PbosTransactionContext = {
          async get<D = Record<string, any>>(collection: string, id: string): Promise<D | null> {
            return getTransactionDocRest<D>(`${collection}/${sanitizeDocId(id)}`, idToken, txToken);
          },
          async list<D = Record<string, any>>(
            collection: string,
            filter?: { field: string; value: unknown }
          ): Promise<PbosStoredDoc<D>[]> {
            const txFilters: Array<{ field: string; value: unknown }> = [];
            if (scope?.ownerUid) {
              txFilters.push({ field: 'ownerUid', value: scope.ownerUid });
            }
            if (filter && filter.field !== 'ownerUid') {
              txFilters.push(filter);
            }
            return queryTransactionCollectionRest<D>(collection, txFilters, idToken, txToken);
          },
          create<D extends Record<string, any>>(collection: string, id: string, data: D): void {
            writes.push({
              type: 'set',
              docPath: `${collection}/${sanitizeDocId(id)}`,
              data: attachTenantScope(data),
              currentExists: false,
            });
          },
          set<D extends Record<string, any>>(collection: string, id: string, data: D): void {
            writes.push({
              type: 'set',
              docPath: `${collection}/${sanitizeDocId(id)}`,
              data: attachTenantScope(data),
            });
          },
          delete(collection: string, id: string): void {
            writes.push({
              type: 'delete',
              docPath: `${collection}/${sanitizeDocId(id)}`,
            });
          },
        };

        const result = await fn(ctx);
        await commitTransactionRest(txToken, writes, idToken);
        return result;
      } catch (err: any) {
        await rollbackTransactionRest(txToken, idToken);
        if (err instanceof PbosPersistenceError) throw err;
        throw new PbosPersistenceError(
          String(err?.code || 'FIRESTORE_REST_TX_FAILED'),
          `Firestore REST transaction failed: ${err?.message || err}`,
          Number(err?.status) || 503
        );
      }
    },
  };
}

/**
 * Isolated in-memory transactional adapter strictly for unit/integration/restart/concurrency tests.
 * Supports passing a shared backing Map across adapter re-instantiations to simulate container replacement!
 */
export class InMemoryPbosBackingStore {
  public collections = new Map<string, Map<string, Record<string, any>>>();
  private lockPromise: Promise<void> = Promise.resolve();

  public getCollection(name: string): Map<string, Record<string, any>> {
    let col = this.collections.get(name);
    if (!col) {
      col = new Map();
      this.collections.set(name, col);
    }
    return col;
  }

  public cloneCollections(): Map<string, Map<string, Record<string, any>>> {
    const snap = new Map<string, Map<string, Record<string, any>>>();
    for (const [colName, docs] of this.collections.entries()) {
      const clonedDocs = new Map<string, Record<string, any>>();
      for (const [docId, val] of docs.entries()) {
        clonedDocs.set(docId, structuredClone(val));
      }
      snap.set(colName, clonedDocs);
    }
    return snap;
  }

  public async serializeTx<T>(fn: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const nextLock = new Promise<void>((res) => {
      release = res;
    });
    const prev = this.lockPromise;
    this.lockPromise = prev.then(() => nextLock);
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

export function createInMemoryPbosAdapter(
  backingStore = new InMemoryPbosBackingStore()
): PbosPersistenceAdapter & { backingStore: InMemoryPbosBackingStore } {
  return {
    driverName: 'test_in_memory',
    targetProjectId: FIRESTORE_TARGET_CONFIG.projectId,
    targetDatabaseId: FIRESTORE_TARGET_CONFIG.databaseId,
    backingStore,

    async getDoc<T = Record<string, any>>(collection: string, id: string): Promise<T | null> {
      const doc = backingStore.getCollection(collection).get(sanitizeDocId(id));
      return doc ? (structuredClone(doc) as T) : null;
    },

    async queryDocs<T = Record<string, any>>(
      collection: string,
      filter?: { field: string; value: unknown }
    ): Promise<PbosStoredDoc<T>[]> {
      const col = backingStore.getCollection(collection);
      const out: PbosStoredDoc<T>[] = [];
      for (const [id, doc] of col.entries()) {
        if (!filter || doc?.[filter.field] === filter.value) {
          out.push({ id, data: structuredClone(doc) as T });
        }
      }
      return out;
    },

    async setDoc<T extends Record<string, any>>(collection: string, id: string, data: T): Promise<void> {
      backingStore.getCollection(collection).set(sanitizeDocId(id), structuredClone(sanitizeForFirestore(data)));
    },

    async deleteDoc(collection: string, id: string): Promise<void> {
      backingStore.getCollection(collection).delete(sanitizeDocId(id));
    },

    async runTransaction<T>(fn: (tx: PbosTransactionContext) => Promise<T>): Promise<T> {
      return backingStore.serializeTx(async () => {
        const snapshot = backingStore.cloneCollections();
        const pendingCreates: Array<{ collection: string; id: string; data: Record<string, any> }> = [];
        const pendingSets: Array<{ collection: string; id: string; data: Record<string, any> }> = [];
        const pendingDeletes: Array<{ collection: string; id: string }> = [];

        try {
          const ctx: PbosTransactionContext = {
            async get<D = Record<string, any>>(collection: string, id: string): Promise<D | null> {
              const doc = snapshot.get(collection)?.get(sanitizeDocId(id));
              return doc ? (structuredClone(doc) as D) : null;
            },
            async list<D = Record<string, any>>(
              collection: string,
              filter?: { field: string; value: unknown }
            ): Promise<PbosStoredDoc<D>[]> {
              const col = snapshot.get(collection);
              if (!col) return [];
              const out: PbosStoredDoc<D>[] = [];
              for (const [id, doc] of col.entries()) {
                if (!filter || doc?.[filter.field] === filter.value) {
                  out.push({ id, data: structuredClone(doc) as D });
                }
              }
              return out;
            },
            create<D extends Record<string, any>>(collection: string, id: string, data: D): void {
              pendingCreates.push({
                collection,
                id: sanitizeDocId(id),
                data: structuredClone(sanitizeForFirestore(data)),
              });
            },
            set<D extends Record<string, any>>(collection: string, id: string, data: D): void {
              pendingSets.push({
                collection,
                id: sanitizeDocId(id),
                data: structuredClone(sanitizeForFirestore(data)),
              });
            },
            delete(collection: string, id: string): void {
              pendingDeletes.push({ collection, id: sanitizeDocId(id) });
            },
          };

          const result = await fn(ctx);

          // Apply atomically only after callback resolves without error
          for (const op of pendingCreates) {
            const col = backingStore.getCollection(op.collection);
            if (col.has(op.id)) {
              throw new PbosPersistenceError(
                'ALREADY_EXISTS',
                `Document ${op.collection}/${op.id} already exists.`,
                409
              );
            }
          }
          for (const op of pendingCreates) {
            backingStore.getCollection(op.collection).set(op.id, op.data);
          }
          for (const op of pendingSets) {
            backingStore.getCollection(op.collection).set(op.id, op.data);
          }
          for (const op of pendingDeletes) {
            backingStore.getCollection(op.collection).delete(op.id);
          }
          return result;
        } catch (err) {
          // Restore snapshot cleanly on any failure
          backingStore.collections = snapshot;
          throw err;
        }
      });
    },
  };
}

let activeAdapterOverride: PbosPersistenceAdapter | null = null;
let defaultTestBackingStore: InMemoryPbosBackingStore | null = null;

export function setPbosPersistenceAdapterForTests(adapter: PbosPersistenceAdapter | null): void {
  activeAdapterOverride = adapter;
}

export function isTestStoreModeEnabled(): boolean {
  return (
    process.env.PBOS_ALLOW_IN_MEMORY_STORE === '1' ||
    process.env.NODE_ENV === 'test' ||
    Boolean(process.env.NODE_TEST_CONTEXT) ||
    process.argv.includes('--test') ||
    process.execArgv.includes('--test')
  );
}

export function resolvePbosPersistenceAdapter(
  idToken?: string,
  explicitScope?: PbosVerifiedTokenScope | null
): PbosPersistenceAdapter {
  if (activeAdapterOverride) return activeAdapterOverride;

  if (isTestStoreModeEnabled()) {
    if (!defaultTestBackingStore) {
      defaultTestBackingStore = new InMemoryPbosBackingStore();
    }
    return createInMemoryPbosAdapter(defaultTestBackingStore);
  }

  // Prefer user-authenticated Firestore REST adapter governed strictly by firestore.rules
  // so Starter Tier projects work without server-side Admin SDK IAM.
  if (idToken && process.env.PBOS_FORCE_ADMIN_SDK !== '1') {
    return createFirestoreRestPbosAdapter(idToken, explicitScope);
  }

  return createFirestoreAdminPbosAdapter();
}

export function resetDefaultTestBackingStore(): InMemoryPbosBackingStore {
  defaultTestBackingStore = new InMemoryPbosBackingStore();
  return defaultTestBackingStore;
}

/**
 * Safely migrates genuine operational records from legacy `.data/pbos-store.json` into Firestore
 * using `create` semantics so existing Firestore documents are NEVER overwritten.
 */
export async function migrateLegacyJsonStoreToFirestore(
  adapter: PbosPersistenceAdapter = createFirestoreAdminPbosAdapter(),
  jsonFilePath = path.resolve(process.cwd(), '.data', 'pbos-store.json')
): Promise<{
  migratedCount: number;
  skippedExistingCount: number;
  sourceFound: boolean;
}> {
  if (!fs.existsSync(jsonFilePath)) {
    return { migratedCount: 0, skippedExistingCount: 0, sourceFound: false };
  }

  const raw = JSON.parse(fs.readFileSync(jsonFilePath, 'utf8')) as Record<string, any>;
  let migratedCount = 0;
  let skippedExistingCount = 0;

  const insertIfMissing = async (collection: string, id: string, doc: Record<string, any>) => {
    const existing = await adapter.getDoc(collection, id);
    if (existing) {
      skippedExistingCount += 1;
      return;
    }
    await adapter.runTransaction(async (tx) => {
      const check = await tx.get(collection, id);
      if (check) {
        skippedExistingCount += 1;
        return;
      }
      tx.create(collection, id, {
        ...doc,
        _migratedFromLegacyJson: true,
        _migratedAt: new Date().toISOString(),
      });
      migratedCount += 1;
    });
  };

  for (const item of Array.isArray(raw.catalog) ? raw.catalog : []) {
    if (item?.sku) await insertIfMissing(PBOS_FIRESTORE_COLLECTIONS.menuCatalog, String(item.sku), item);
  }
  for (const inv of Array.isArray(raw.inventory) ? raw.inventory : []) {
    if (inv?.ingredientCode) {
      const id = `${inv.outletId || 'valayapatty-main'}__${inv.ingredientCode}`;
      await insertIfMissing(PBOS_FIRESTORE_COLLECTIONS.inventory, id, inv);
    }
  }
  for (const rec of Array.isArray(raw.recipes) ? raw.recipes : []) {
    if (rec?.recipeId) {
      const id = `${rec.outletId || 'valayapatty-main'}__${rec.recipeId}`;
      await insertIfMissing(PBOS_FIRESTORE_COLLECTIONS.recipes, id, rec);
    }
  }
  for (const bill of Array.isArray(raw.bills) ? raw.bills : []) {
    if (bill?.billId) await insertIfMissing(PBOS_FIRESTORE_COLLECTIONS.bills, String(bill.billId), bill);
  }
  for (const order of Array.isArray(raw.orders) ? raw.orders : []) {
    if (order?.orderId) await insertIfMissing(PBOS_FIRESTORE_COLLECTIONS.orders, String(order.orderId), order);
  }
  for (const cust of Array.isArray(raw.loyaltyCustomers) ? raw.loyaltyCustomers : []) {
    if (cust?.customerKey) {
      await insertIfMissing(PBOS_FIRESTORE_COLLECTIONS.loyaltyCustomers, String(cust.customerKey), cust);
    }
  }
  for (const wb of Array.isArray(raw.winBackRecommendations) ? raw.winBackRecommendations : []) {
    if (wb?.recommendationId) {
      await insertIfMissing(
        PBOS_FIRESTORE_COLLECTIONS.winBackRecommendations,
        String(wb.recommendationId),
        wb
      );
    }
  }
  for (const rev of Array.isArray(raw.reviews) ? raw.reviews : []) {
    if (rev?.reviewId) await insertIfMissing(PBOS_FIRESTORE_COLLECTIONS.reviews, String(rev.reviewId), rev);
  }
  for (const sh of Array.isArray(raw.shiftClosings) ? raw.shiftClosings : []) {
    if (sh?.shiftId) {
      await insertIfMissing(PBOS_FIRESTORE_COLLECTIONS.shiftClosings, String(sh.shiftId), sh);
    }
  }
  for (const wf of Array.isArray(raw.workflowLogs) ? raw.workflowLogs : []) {
    if (wf?.executionId) {
      await insertIfMissing(PBOS_FIRESTORE_COLLECTIONS.internalEvents, String(wf.executionId), wf);
    }
  }
  if (raw.processedIdempotencyKeys && typeof raw.processedIdempotencyKeys === 'object') {
    for (const [idemKey, targetId] of Object.entries(raw.processedIdempotencyKeys)) {
      await insertIfMissing(PBOS_FIRESTORE_COLLECTIONS.idempotency, String(idemKey), {
        idempotencyKey: idemKey,
        entityId: String(targetId),
        createdAt: new Date().toISOString(),
      });
    }
  }

  return { migratedCount, skippedExistingCount, sourceFound: true };
}

/**
 * AES-256-GCM Encrypted Offline POS Queue Recovery Vault.
 * Strictly reserved for offline POS buffering (NEVER used as authoritative live database).
 */
export interface EncryptedOfflineBillEnvelope {
  algorithm: 'aes-256-gcm';
  iv: string;
  authTag: string;
  ciphertext: string;
  idempotencyKey: string;
  outletId: string;
  capturedAt: string;
}

function resolveOfflineCipherKey(secretOverride?: string, legacyDecrypt = false): Buffer {
  const secret = secretOverride || process.env.PBOS_OFFLINE_QUEUE_KEY;
  // Historical envelopes can be recovered only with an explicitly supplied key;
  // new captures and environment-provisioned keys always require 32+ characters.
  const minimum = legacyDecrypt && secretOverride ? 1 : 32;
  if (!secret || secret.trim().length < minimum) {
    throw new PbosPersistenceError('OFFLINE_KEY_REQUIRED', 'Provision a dedicated offline encryption key of at least 32 characters before using the recovery vault.', 503);
  }
  return crypto.createHash('sha256').update(secret).digest();
}

export function encryptOfflineBillQueueEntry(
  payload: {
    outletId: string;
    idempotencyKey: string;
    offlineCreatedAt: string;
    paymentMode: 'upi' | 'cash' | 'card' | 'split';
    customerName?: string;
    customerPhone?: string;
    whatsappOptIn?: boolean;
    items: Array<{ sku: string; qty: number; unitPriceInr?: number; gstRatePct?: number }>;
  },
  secretOverride?: string
): EncryptedOfflineBillEnvelope {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', resolveOfflineCipherKey(secretOverride), iv);
  const serialized = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(serialized, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    algorithm: 'aes-256-gcm',
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
    idempotencyKey: payload.idempotencyKey,
    outletId: payload.outletId,
    capturedAt: payload.offlineCreatedAt,
  };
}

export function decryptOfflineBillQueueEntry<T = Record<string, any>>(
  envelope: EncryptedOfflineBillEnvelope,
  secretOverride?: string
): T {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    resolveOfflineCipherKey(secretOverride, true),
    Buffer.from(envelope.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(envelope.authTag, 'base64'));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
  return JSON.parse(plain) as T;
}
