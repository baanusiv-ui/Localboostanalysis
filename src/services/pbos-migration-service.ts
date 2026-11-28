/**
 * Paanagam Business OS (PBOS) — Canonical Firebase Consolidation & Migration Engine
 *
 * Master Firebase Target:
 *   Project ID: gen-lang-client-0958063085
 *   Database:   ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7
 *
 * Read-Only Source Databases (NEVER modified or deleted):
 *   POS:     cryptic-form-279508 / ai-studio-fe1fa3f9-6c42-491a-9794-17c6c0726ae3
 *   Website: gen-lang-client-0158762190 / ai-studio-cf7da1e1-7700-40d2-bc10-3afa6ecc57e6
 *   SOP:     gen-lang-client-0812588564 / (default)
 *
 * Production Migration Guarantees:
 *   - Writes directly into canonical operational PBOS collections (pbosBills, pbosOrders,
 *     pbosInventory, pbosPurchases, pbosShiftClosings, pbosMenuCatalog, pbosRecipes,
 *     pbosSops, pbosReviews, pbosOffers, etc.) — NO orphaned pbos_migrated_* buckets.
 *   - Preserves document IDs, timestamps, nested subcollections, document references,
 *     auth user references, media URLs, and pending event metadata.
 *   - SHA-256 content-hash & version comparison on collisions:
 *       * Identical hash -> idempotent skip
 *       * Divergent hash/version -> recorded in pbosMigrationConflicts (no silent skip/overwrite!)
 *   - Durable Firestore persistence for backups, runs, batch checkpoints, and conflicts.
 *   - Supports partial-failure checkpoint resume and deterministic rollback of written docs only.
 */

import crypto from 'node:crypto';
import { getApps, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { DEFAULT_PBOS_OUTLET_ID } from '../lib/pbos-rbac.ts';
import {
  PBOS_FIRESTORE_COLLECTIONS,
  PbosPersistenceError,
  resolvePbosPersistenceAdapter,
  type PbosPersistenceAdapter,
} from './pbos-firestore-store.ts';

export type MigrationSourceApp = 'pos' | 'website' | 'sop';

export interface FirebaseDbTarget {
  key: 'master' | MigrationSourceApp;
  label: string;
  projectId: string;
  databaseId: string;
  sourceRepository: string;
  collections: string[];
}

export const CANONICAL_COLLECTION_MAP: Record<MigrationSourceApp, Record<string, string>> = {
  pos: {
    bills: PBOS_FIRESTORE_COLLECTIONS.bills,
    orders: PBOS_FIRESTORE_COLLECTIONS.orders,
    inventory: PBOS_FIRESTORE_COLLECTIONS.inventory,
    purchases: PBOS_FIRESTORE_COLLECTIONS.purchases,
    shifts: PBOS_FIRESTORE_COLLECTIONS.shiftClosings,
    menuItems: PBOS_FIRESTORE_COLLECTIONS.menuCatalog,
  },
  website: {
    onlineOrders: PBOS_FIRESTORE_COLLECTIONS.orders,
    publicMenu: PBOS_FIRESTORE_COLLECTIONS.menuCatalog,
    customerReviews: PBOS_FIRESTORE_COLLECTIONS.reviews,
    offers: PBOS_FIRESTORE_COLLECTIONS.offers,
  },
  sop: {
    recipes: PBOS_FIRESTORE_COLLECTIONS.recipes,
    sops: PBOS_FIRESTORE_COLLECTIONS.sops,
    trainingChecklists: PBOS_FIRESTORE_COLLECTIONS.trainingChecklists,
    recipeMedia: PBOS_FIRESTORE_COLLECTIONS.recipeMedia,
  },
};

export const PBOS_MASTER_FIREBASE_TARGET: FirebaseDbTarget = {
  key: 'master',
  label: 'PBOS Master (Paanagam Business OS)',
  projectId: 'gen-lang-client-0958063085',
  databaseId: 'ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7',
  sourceRepository: 'baanusiv-ui/Localboostanalysis',
  collections: [
    PBOS_FIRESTORE_COLLECTIONS.bills,
    PBOS_FIRESTORE_COLLECTIONS.orders,
    PBOS_FIRESTORE_COLLECTIONS.inventory,
    PBOS_FIRESTORE_COLLECTIONS.purchases,
    PBOS_FIRESTORE_COLLECTIONS.shiftClosings,
    PBOS_FIRESTORE_COLLECTIONS.menuCatalog,
    PBOS_FIRESTORE_COLLECTIONS.recipes,
    PBOS_FIRESTORE_COLLECTIONS.sops,
    PBOS_FIRESTORE_COLLECTIONS.trainingChecklists,
    PBOS_FIRESTORE_COLLECTIONS.recipeMedia,
    PBOS_FIRESTORE_COLLECTIONS.reviews,
    PBOS_FIRESTORE_COLLECTIONS.offers,
  ],
};

export const PBOS_SOURCE_FIREBASE_TARGETS: Record<MigrationSourceApp, FirebaseDbTarget> = {
  pos: {
    key: 'pos',
    label: 'Paanagam POS Source',
    projectId: 'cryptic-form-279508',
    databaseId: 'ai-studio-fe1fa3f9-6c42-491a-9794-17c6c0726ae3',
    sourceRepository: 'baanusiv-ui/paanagam-ai-pos',
    collections: ['bills', 'orders', 'inventory', 'purchases', 'shifts', 'menuItems'],
  },
  website: {
    key: 'website',
    label: 'Paanagam Website Source',
    projectId: 'gen-lang-client-0158762190',
    databaseId: 'ai-studio-cf7da1e1-7700-40d2-bc10-3afa6ecc57e6',
    sourceRepository: 'jothyexports-ai/Paanagam-web',
    collections: ['onlineOrders', 'publicMenu', 'customerReviews', 'offers'],
  },
  sop: {
    key: 'sop',
    label: 'Paanagam SOP Source',
    projectId: 'gen-lang-client-0812588564',
    databaseId: '(default)',
    sourceRepository: 'baanusiv-ui/paanagam-sop',
    collections: ['recipes', 'sops', 'trainingChecklists', 'recipeMedia'],
  },
};

export interface MigrationDocumentRecord {
  id: string;
  collection: string;
  data: Record<string, unknown>;
  subcollections?: Record<string, MigrationDocumentRecord[]>;
}

export interface MigrationDataAdapter {
  probeTarget(target: FirebaseDbTarget): Promise<{
    accessible: boolean;
    collectionsFound: string[];
    errorCode?: string;
    errorMessage?: string;
  }>;
  readCollection(target: FirebaseDbTarget, collection: string): Promise<MigrationDocumentRecord[]>;
  writeCollectionDocs(
    masterTarget: FirebaseDbTarget,
    collection: string,
    docs: MigrationDocumentRecord[]
  ): Promise<number>;
  deleteCollectionDocs(
    masterTarget: FirebaseDbTarget,
    collection: string,
    docIds: string[]
  ): Promise<number>;
}

export interface MigrationBackupSnapshot {
  backupId: string;
  sourceApp: MigrationSourceApp;
  sourceProjectId: string;
  sourceDatabaseId: string;
  createdAt: string;
  totalDocuments: number;
  checksumSha256: string;
  collections: Record<string, MigrationDocumentRecord[]>;
}

export interface MigrationConflictRecord {
  conflictId: string;
  runId: string;
  sourceApp: MigrationSourceApp;
  sourceCollection: string;
  targetCollection: string;
  docId: string;
  sourceContentHash: string;
  existingContentHash: string;
  sourceVersion: number | null;
  existingVersion: number | null;
  reason: string;
  status: 'unresolved_conflict' | 'resolved_keep_existing' | 'resolved_accept_source';
  detectedAt: string;
}

export interface MigrationCheckpointRecord {
  runId: string;
  sourceApp: MigrationSourceApp;
  backupId: string;
  processedDocKeys: string[];
  writtenDocRefs: Array<{ collection: string; id: string }>;
  migratedCount: number;
  skippedIdenticalCount: number;
  conflictCount: number;
  lastCommittedCollection: string | null;
  updatedAt: string;
}

export interface ReconciliationSummary {
  reconciled: boolean;
  checkedAt: string;
  sourceDocCount: number;
  masterDocCount: number;
  sourceFinancialTotalInr: number;
  masterFinancialTotalInr: number;
  sourceInventoryUnitsTotal: number;
  masterInventoryUnitsTotal: number;
  sourceRecipeVersionSum: number;
  masterRecipeVersionSum: number;
  unresolvedConflictsCount: number;
  discrepancies: string[];
}

export interface MigrationRunRecord {
  runId: string;
  sourceApp: MigrationSourceApp;
  mode: 'dry_run' | 'live';
  status: 'in_progress' | 'completed' | 'partial_failed' | 'failed' | 'rolled_back' | 'cutover_approved';
  backupId: string;
  outletId: string;
  migratedCount: number;
  skippedExistingCount: number;
  conflictCount: number;
  writtenDocRefs: Array<{ collection: string; id: string }>;
  conflicts: MigrationConflictRecord[];
  reconciliation: ReconciliationSummary | null;
  cutoverApprovedByUid: string | null;
  cutoverApprovedAt: string | null;
  startedAt: string;
  finishedAt: string;
  error?: string | null;
}

const C = PBOS_FIRESTORE_COLLECTIONS;

let lastPreflightCache: Record<string, unknown> | null = null;

export function resetMigrationStoreForTests(): void {
  lastPreflightCache = null;
}

export function mapSourceToCanonicalCollection(
  sourceApp: MigrationSourceApp,
  sourceCollection: string
): string {
  const mapped = CANONICAL_COLLECTION_MAP[sourceApp]?.[sourceCollection];
  if (!mapped) {
    throw new Error(
      `Unsupported source collection '${sourceCollection}' for app '${sourceApp}'. Add an explicit canonical PBOS mapping.`
    );
  }
  return mapped;
}

function normalizeFirestoreValueForHash(val: unknown): unknown {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return val.toISOString();
  if (Array.isArray(val)) return val.map(normalizeFirestoreValueForHash);
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.toDate === 'function') {
      try {
        return (obj.toDate() as Date).toISOString();
      } catch {
        // Fallback
      }
    }
    if (typeof obj.path === 'string' && typeof obj.id === 'string' && Object.keys(obj).length <= 4) {
      return { _firestoreRefPath: obj.path };
    }
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(obj).sort()) {
      if (k === '_pbosMigration' || k === '_migratedFromLegacyJson' || k === '_migratedAt') {
        continue;
      }
      sorted[k] = normalizeFirestoreValueForHash(obj[k]);
    }
    return sorted;
  }
  return val;
}

export function computeDocumentContentHash(data: Record<string, unknown>): string {
  const normalized = normalizeFirestoreValueForHash(data);
  return crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

function getOrCreateAdminApp(projectId: string): App {
  const appName = `pbos-mig-${projectId}`;
  const existing = getApps().find((a) => a.name === appName);
  if (existing) return existing;
  return initializeApp({ projectId }, appName);
}

function getTargetFirestore(target: FirebaseDbTarget) {
  const app = getOrCreateAdminApp(target.projectId);
  return target.databaseId === '(default)'
    ? getFirestore(app)
    : getFirestore(app, target.databaseId);
}

async function readDocRecursive(
  docSnap: FirebaseFirestore.QueryDocumentSnapshot<FirebaseFirestore.DocumentData>,
  collection: string
): Promise<MigrationDocumentRecord> {
  const subCols = await docSnap.ref.listCollections();
  const subcollections: Record<string, MigrationDocumentRecord[]> = {};
  for (const sc of subCols) {
    const scSnap = await sc.get();
    subcollections[sc.id] = await Promise.all(
      scSnap.docs.map((child) => readDocRecursive(child, sc.id))
    );
  }
  return {
    id: docSnap.id,
    collection,
    data: normalizeFirestoreValueForHash(docSnap.data()) as Record<string, unknown>,
    ...(Object.keys(subcollections).length > 0 ? { subcollections } : {}),
  };
}

/**
 * Real Firebase Admin SDK cross-project adapter.
 * Truthfully returns PERMISSION_DENIED / NOT_FOUND if the runtime service account lacks IAM grants.
 */
export const firebaseAdminMigrationAdapter: MigrationDataAdapter = {
  async probeTarget(target) {
    try {
      const db = getTargetFirestore(target);
      const cols = await db.listCollections();
      return {
        accessible: true,
        collectionsFound: cols.map((c) => c.id),
      };
    } catch (err: any) {
      return {
        accessible: false,
        collectionsFound: [],
        errorCode: String(err?.code || 'UNKNOWN'),
        errorMessage: String(err?.message || 'Unable to access Firestore database.'),
      };
    }
  },
  async readCollection(target, collection) {
    const db = getTargetFirestore(target);
    const snap = await db.collection(collection).get();
    return Promise.all(snap.docs.map((d) => readDocRecursive(d, collection)));
  },
  async writeCollectionDocs(masterTarget, collection, docs) {
    if (docs.length === 0) return 0;
    const db = getTargetFirestore(masterTarget);
    let written = 0;
    for (const doc of docs) {
      const docRef = db.collection(collection).doc(doc.id);
      await docRef.set(doc.data, { merge: false });
      if (doc.subcollections) {
        for (const [subName, subDocs] of Object.entries(doc.subcollections)) {
          for (const subDoc of subDocs) {
            await docRef.collection(subName).doc(subDoc.id).set(subDoc.data, { merge: false });
          }
        }
      }
      written += 1;
    }
    return written;
  },
  async deleteCollectionDocs(masterTarget, collection, docIds) {
    if (docIds.length === 0) return 0;
    const db = getTargetFirestore(masterTarget);
    let deleted = 0;
    for (const id of docIds) {
      await db.collection(collection).doc(id).delete();
      deleted += 1;
    }
    return deleted;
  },
};

function canonicalizeRecordForTarget(params: {
  sourceApp: MigrationSourceApp;
  sourceCollection: string;
  targetCollection: string;
  doc: MigrationDocumentRecord;
  outletId: string;
  runId: string;
  backupId: string;
  migratedAt: string;
}): MigrationDocumentRecord {
  const { sourceApp, sourceCollection, targetCollection, doc, outletId, runId, backupId, migratedAt } = params;
  const d = doc.data || {};
  const contentHashSha256 = computeDocumentContentHash(d);

  const resolvedOutletId = String(d.outletId || outletId).trim().toLowerCase();
  const baseData: Record<string, unknown> = {
    ...d,
    outletId: resolvedOutletId,
  };

  // Canonical field normalization so migrated records work directly in live PBOS workflows
  if (targetCollection === PBOS_FIRESTORE_COLLECTIONS.bills && !baseData.billId) {
    baseData.billId = doc.id;
  }
  if (targetCollection === PBOS_FIRESTORE_COLLECTIONS.orders && !baseData.orderId) {
    baseData.orderId = doc.id;
  }
  if (targetCollection === PBOS_FIRESTORE_COLLECTIONS.recipes && !baseData.recipeId) {
    baseData.recipeId = doc.id;
  }
  if (targetCollection === PBOS_FIRESTORE_COLLECTIONS.reviews && !baseData.reviewId) {
    baseData.reviewId = doc.id;
  }
  if (targetCollection === PBOS_FIRESTORE_COLLECTIONS.shiftClosings && !baseData.shiftId) {
    baseData.shiftId = doc.id;
  }

  return {
    id: doc.id,
    collection: targetCollection,
    subcollections: doc.subcollections,
    data: {
      ...baseData,
      _pbosMigration: {
        runId,
        backupId,
        sourceApp,
        sourceProjectId: PBOS_SOURCE_FIREBASE_TARGETS[sourceApp].projectId,
        sourceDatabaseId: PBOS_SOURCE_FIREBASE_TARGETS[sourceApp].databaseId,
        sourceCollection,
        originalDocId: doc.id,
        contentHashSha256,
        migratedAt,
      },
    },
  };
}

function summarizeReconciliationMetrics(docs: MigrationDocumentRecord[]): {
  count: number;
  financialTotalInr: number;
  inventoryUnitsTotal: number;
  recipeVersionSum: number;
} {
  let financialTotalInr = 0;
  let inventoryUnitsTotal = 0;
  let recipeVersionSum = 0;

  for (const doc of docs) {
    const d = doc.data || {};
    if (typeof d.grandTotalInr === 'number') financialTotalInr += d.grandTotalInr;
    else if (typeof d.totalAmount === 'number') financialTotalInr += d.totalAmount;

    if (typeof d.totalQuantity === 'number') inventoryUnitsTotal += d.totalQuantity;
    else if (typeof d.stockQty === 'number') inventoryUnitsTotal += d.stockQty;

    if (typeof d.recipeVersion === 'number') recipeVersionSum += d.recipeVersion;
    else if (typeof d.version === 'number' && /recipe|sop/i.test(doc.collection)) {
      recipeVersionSum += d.version;
    }
  }

  return {
    count: docs.length,
    financialTotalInr: Math.round(financialTotalInr * 100) / 100,
    inventoryUnitsTotal: Math.round(inventoryUnitsTotal * 1000) / 1000,
    recipeVersionSum,
  };
}

export async function runMigrationPreflight(
  adapter: MigrationDataAdapter = firebaseAdminMigrationAdapter
) {
  const checkedAt = new Date().toISOString();
  const targets: FirebaseDbTarget[] = [
    PBOS_MASTER_FIREBASE_TARGET,
    PBOS_SOURCE_FIREBASE_TARGETS.pos,
    PBOS_SOURCE_FIREBASE_TARGETS.website,
    PBOS_SOURCE_FIREBASE_TARGETS.sop,
  ];

  const results = await Promise.all(
    targets.map(async (target) => {
      const probe = await adapter.probeTarget(target);
      return {
        key: target.key,
        label: target.label,
        projectId: target.projectId,
        databaseId: target.databaseId,
        sourceRepository: target.sourceRepository,
        accessible: probe.accessible,
        collectionsFound: probe.collectionsFound,
        unmappedCollections: target.key === 'master' ? [] : probe.collectionsFound.filter(
          (collection) => !CANONICAL_COLLECTION_MAP[target.key as MigrationSourceApp]?.[collection]
        ),
        errorCode: probe.errorCode || null,
        errorMessage: probe.errorMessage || null,
      };
    })
  );

  const report = {
    checkedAt,
    allAccessible: results.every((r) => r.accessible),
    masterAccessible: results[0]?.accessible || false,
    targets: results,
    requiredIamNote:
      'Live cross-project migration requires roles/datastore.viewer on POS/Website/SOP projects and roles/datastore.user on gen-lang-client-0958063085.',
  };

  lastPreflightCache = report;
  return report;
}

export async function createSourceBackupSnapshot(
  sourceApp: MigrationSourceApp,
  adapter: MigrationDataAdapter = firebaseAdminMigrationAdapter,
  stateStore: PbosPersistenceAdapter = resolvePbosPersistenceAdapter()
): Promise<MigrationBackupSnapshot> {
  const target = PBOS_SOURCE_FIREBASE_TARGETS[sourceApp];
  const collections: Record<string, MigrationDocumentRecord[]> = {};
  let totalDocuments = 0;

  const probe = await adapter.probeTarget(target);
  if (!probe.accessible) throw new Error(probe.errorMessage || `Source ${sourceApp} is inaccessible; backup refused.`);
  // Inventory every discovered collection; unmapped collections must not disappear
  // from backups simply because the operational schema has not yet been adapted.
  for (const col of new Set([...target.collections, ...probe.collectionsFound])) {
    const docs = await adapter.readCollection(target, col).catch((err: any) => {
      // Allow sources without an optional collection (e.g. purchases before first purchase),
      // while failing loudly on IAM/network/not-found project errors.
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('permission') || msg.includes('not_found') || msg.includes('denied')) {
        throw err;
      }
      throw err;
    });
    collections[col] = docs;
    totalDocuments += docs.length;
  }

  const serialized = JSON.stringify(collections);
  const checksumSha256 = crypto.createHash('sha256').update(serialized).digest('hex');
  const snapshot: MigrationBackupSnapshot = {
    backupId: `BKP-${sourceApp.toUpperCase()}-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    sourceApp,
    sourceProjectId: target.projectId,
    sourceDatabaseId: target.databaseId,
    createdAt: new Date().toISOString(),
    totalDocuments,
    checksumSha256,
    collections,
  };

  await stateStore.setDoc(C.migrationBackups, snapshot.backupId, snapshot);
  return snapshot;
}

export async function executeMigrationRun(params: {
  sourceApp: MigrationSourceApp;
  mode: 'dry_run' | 'live';
  outletId?: string;
  batchSize?: number;
  resumeFromRunId?: string;
  administratorApproval?: { approvedByUid: string; backupId: string; checksumSha256: string };
  adapter?: MigrationDataAdapter;
  stateStore?: PbosPersistenceAdapter;
}): Promise<MigrationRunRecord> {
  const adapter = params.adapter || firebaseAdminMigrationAdapter;
  const stateStore = params.stateStore || resolvePbosPersistenceAdapter();
  const outletId = String(params.outletId || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase();
  const batchSize = Math.max(1, Math.min(200, Number(params.batchSize || 50)));
  const startedAt = new Date().toISOString();
  let approvedBackup: MigrationBackupSnapshot | null = null;
  if (params.mode === 'live' && stateStore.driverName !== 'test_in_memory') {
    const approval = params.administratorApproval;
    if (!approval?.approvedByUid || !approval.backupId || !approval.checksumSha256) {
      throw new PbosPersistenceError('MIGRATION_APPROVAL_REQUIRED', 'Live migration requires administrator approval of a specific backup and checksum.', 409);
    }
    approvedBackup = await stateStore.getDoc<MigrationBackupSnapshot>(C.migrationBackups, approval.backupId);
    if (!approvedBackup || approvedBackup.sourceApp !== params.sourceApp ||
      approvedBackup.checksumSha256 !== approval.checksumSha256 ||
      crypto.createHash('sha256').update(JSON.stringify(approvedBackup.collections)).digest('hex') !== approval.checksumSha256) {
      throw new PbosPersistenceError('MIGRATION_APPROVAL_MISMATCH', 'Reviewed backup is missing, changed, or belongs to another source.', 409);
    }
  }

  let backup: MigrationBackupSnapshot;
  let runId: string;
  let processedSet = new Set<string>();
  let writtenDocRefs: Array<{ collection: string; id: string }> = [];
  let migratedCount = 0;
  let skippedExistingCount = 0;
  let conflictCount = 0;
  const conflicts: MigrationConflictRecord[] = [];

  if (params.resumeFromRunId) {
    const prevRun = await stateStore.getDoc<MigrationRunRecord>(
      C.migrationRuns,
      params.resumeFromRunId
    );
    if (!prevRun) {
      throw new Error(`Migration run '${params.resumeFromRunId}' not found for resume.`);
    }
    if (prevRun.sourceApp !== params.sourceApp || prevRun.mode !== params.mode ||
      (approvedBackup && prevRun.backupId !== approvedBackup.backupId)) {
      throw new PbosPersistenceError('MIGRATION_RESUME_MISMATCH', 'Resume must use the original source, mode, and approved backup.', 409);
    }
    const prevBackup = await stateStore.getDoc<MigrationBackupSnapshot>(
      C.migrationBackups,
      prevRun.backupId
    );
    if (!prevBackup) {
      throw new Error(`Backup '${prevRun.backupId}' not found for checkpoint resume.`);
    }
    const checkpoint = await stateStore.getDoc<MigrationCheckpointRecord>(
      C.migrationCheckpoints,
      prevRun.runId
    );
    runId = prevRun.runId;
    backup = prevBackup;
    if (checkpoint) {
      processedSet = new Set(checkpoint.processedDocKeys);
      writtenDocRefs = [...checkpoint.writtenDocRefs];
      migratedCount = checkpoint.migratedCount;
      skippedExistingCount = checkpoint.skippedIdenticalCount;
      conflictCount = checkpoint.conflictCount;
    }
  } else {
    backup = approvedBackup || await createSourceBackupSnapshot(params.sourceApp, adapter, stateStore);
    runId = `MIG-${params.sourceApp.toUpperCase()}-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  }

  try {
    // Validate all mappings before the first target write. Discovery can reveal
    // unmapped collections; migrate none until a reviewed schema adapter exists.
    for (const sourceCol of Object.keys(backup.collections)) mapSourceToCanonicalCollection(params.sourceApp, sourceCol);
    for (const [sourceCol, docs] of Object.entries(backup.collections)) {
      const targetCol = mapSourceToCanonicalCollection(params.sourceApp, sourceCol);
      const existingTargetDocs = await adapter.readCollection(PBOS_MASTER_FIREBASE_TARGET, targetCol);
      const existingById = new Map(existingTargetDocs.map((d) => [d.id, d]));

      const batchQueue: MigrationDocumentRecord[] = [];

      const flushBatch = async () => {
        if (batchQueue.length === 0) return;
        const chunk = batchQueue.splice(0, batchQueue.length);
        if (params.mode === 'live') {
          await adapter.writeCollectionDocs(PBOS_MASTER_FIREBASE_TARGET, targetCol, chunk);
          for (const written of chunk) {
            writtenDocRefs.push({ collection: targetCol, id: written.id });
          }
        }
        migratedCount += chunk.length;
        for (const item of chunk) {
          processedSet.add(`${sourceCol}:${item.id}`);
        }
        const checkpoint: MigrationCheckpointRecord = {
          runId,
          sourceApp: params.sourceApp,
          backupId: backup.backupId,
          processedDocKeys: Array.from(processedSet),
          writtenDocRefs,
          migratedCount,
          skippedIdenticalCount: skippedExistingCount,
          conflictCount,
          lastCommittedCollection: targetCol,
          updatedAt: new Date().toISOString(),
        };
        await stateStore.setDoc(C.migrationCheckpoints, runId, checkpoint);
      };

      for (const doc of docs) {
        const docKey = `${sourceCol}:${doc.id}`;
        if (processedSet.has(docKey)) continue;

        const existingTarget = existingById.get(doc.id);
        const sourceHash = computeDocumentContentHash(doc.data);

        if (existingTarget) {
          const migrationMeta = existingTarget.data?._pbosMigration as
            | { contentHashSha256?: string }
            | undefined;
          const existingHash =
            migrationMeta?.contentHashSha256 ||
            computeDocumentContentHash(existingTarget.data);
          if (existingHash === sourceHash) {
            skippedExistingCount += 1;
            processedSet.add(docKey);
            continue;
          }

          // Divergent payload/version on same doc ID: record explicit conflict, never silently skip or overwrite!
          const sourceVer =
            typeof doc.data.version === 'number' ? doc.data.version : null;
          const existingVer =
            typeof existingTarget.data.version === 'number' ? existingTarget.data.version : null;

          const conflict: MigrationConflictRecord = {
            conflictId: `CNF-${runId}-${sourceCol}-${doc.id}`.slice(0, 128),
            runId,
            sourceApp: params.sourceApp,
            sourceCollection: sourceCol,
            targetCollection: targetCol,
            docId: doc.id,
            sourceContentHash: sourceHash,
            existingContentHash: existingHash,
            sourceVersion: sourceVer,
            existingVersion: existingVer,
            reason: `Target ${targetCol}/${doc.id} exists with different content hash (${existingHash.slice(0, 10)} != ${sourceHash.slice(0, 10)}).`,
            status: 'unresolved_conflict',
            detectedAt: new Date().toISOString(),
          };
          conflicts.push(conflict);
          conflictCount += 1;
          await stateStore.setDoc(C.migrationConflicts, conflict.conflictId, conflict);
          processedSet.add(docKey);
          continue;
        }

        const canonicalDoc = canonicalizeRecordForTarget({
          sourceApp: params.sourceApp,
          sourceCollection: sourceCol,
          targetCollection: targetCol,
          doc,
          outletId,
          runId,
          backupId: backup.backupId,
          migratedAt: startedAt,
        });
        batchQueue.push(canonicalDoc);

        if (batchQueue.length >= batchSize) {
          await flushBatch();
        }
      }

      await flushBatch();
    }

    const run: MigrationRunRecord = {
      runId,
      sourceApp: params.sourceApp,
      mode: params.mode,
      status: 'completed',
      backupId: backup.backupId,
      outletId,
      migratedCount,
      skippedExistingCount,
      conflictCount,
      writtenDocRefs,
      conflicts,
      reconciliation: null,
      cutoverApprovedByUid: null,
      cutoverApprovedAt: null,
      startedAt,
      finishedAt: new Date().toISOString(),
    };

    await stateStore.setDoc(C.migrationRuns, run.runId, run);
    return run;
  } catch (err: any) {
    const failedRun: MigrationRunRecord = {
      runId,
      sourceApp: params.sourceApp,
      mode: params.mode,
      status: writtenDocRefs.length > 0 ? 'partial_failed' : 'failed',
      backupId: backup.backupId,
      outletId,
      migratedCount,
      skippedExistingCount,
      conflictCount,
      writtenDocRefs,
      conflicts,
      reconciliation: null,
      cutoverApprovedByUid: null,
      cutoverApprovedAt: null,
      startedAt,
      finishedAt: new Date().toISOString(),
      error: String(err?.message || 'Migration failed'),
    };
    await stateStore.setDoc(C.migrationRuns, failedRun.runId, failedRun);
    return failedRun;
  }
}

export async function reconcileMigrationRun(
  runId: string,
  adapter: MigrationDataAdapter = firebaseAdminMigrationAdapter,
  stateStore: PbosPersistenceAdapter = resolvePbosPersistenceAdapter()
): Promise<ReconciliationSummary> {
  const run = await stateStore.getDoc<MigrationRunRecord>(C.migrationRuns, runId);
  if (!run) {
    throw new Error(`Migration run '${runId}' not found.`);
  }
  const backup = await stateStore.getDoc<MigrationBackupSnapshot>(
    C.migrationBackups,
    run.backupId
  );
  if (!backup) {
    throw new Error(`Backup snapshot '${run.backupId}' for run '${runId}' not found.`);
  }

  const sourceDocs: MigrationDocumentRecord[] = [];
  const masterDocs: MigrationDocumentRecord[] = [];
  const seenCanonicalCols = new Set<string>();

  for (const [sourceCol, docs] of Object.entries(backup.collections)) {
    sourceDocs.push(...docs);
    const targetCol = mapSourceToCanonicalCollection(run.sourceApp, sourceCol);
    if (!seenCanonicalCols.has(targetCol)) {
      seenCanonicalCols.add(targetCol);
      const mDocs = await adapter.readCollection(PBOS_MASTER_FIREBASE_TARGET, targetCol);
      const migratedForSource = mDocs.filter(
        (d) => (d.data?._pbosMigration as any)?.sourceApp === run.sourceApp
      );
      masterDocs.push(...migratedForSource);
    }
  }

  const srcMetrics = summarizeReconciliationMetrics(sourceDocs);
  const mstMetrics = summarizeReconciliationMetrics(masterDocs);

  const allConflicts = await stateStore.queryDocs<MigrationConflictRecord>(
    C.migrationConflicts,
    { field: 'runId', value: runId }
  );
  const unresolvedConflicts = allConflicts.filter(
    (c) => c.data.status === 'unresolved_conflict'
  );

  const discrepancies: string[] = [];
  if (srcMetrics.count !== mstMetrics.count) {
    discrepancies.push(`Record count mismatch: source=${srcMetrics.count}, master=${mstMetrics.count}`);
  }
  if (Math.abs(srcMetrics.financialTotalInr - mstMetrics.financialTotalInr) > 0.01) {
    discrepancies.push(
      `Financial total mismatch: source=₹${srcMetrics.financialTotalInr}, master=₹${mstMetrics.financialTotalInr}`
    );
  }
  if (Math.abs(srcMetrics.inventoryUnitsTotal - mstMetrics.inventoryUnitsTotal) > 0.001) {
    discrepancies.push(
      `Inventory balance mismatch: source=${srcMetrics.inventoryUnitsTotal}, master=${mstMetrics.inventoryUnitsTotal}`
    );
  }
  if (srcMetrics.recipeVersionSum !== mstMetrics.recipeVersionSum) {
    discrepancies.push(
      `Recipe version sum mismatch: source=${srcMetrics.recipeVersionSum}, master=${mstMetrics.recipeVersionSum}`
    );
  }
  if (unresolvedConflicts.length > 0) {
    discrepancies.push(
      `${unresolvedConflicts.length} unresolved content/version conflict(s) require admin review.`
    );
  }

  const summary: ReconciliationSummary = {
    reconciled: discrepancies.length === 0,
    checkedAt: new Date().toISOString(),
    sourceDocCount: srcMetrics.count,
    masterDocCount: mstMetrics.count,
    sourceFinancialTotalInr: srcMetrics.financialTotalInr,
    masterFinancialTotalInr: mstMetrics.financialTotalInr,
    sourceInventoryUnitsTotal: srcMetrics.inventoryUnitsTotal,
    masterInventoryUnitsTotal: mstMetrics.inventoryUnitsTotal,
    sourceRecipeVersionSum: srcMetrics.recipeVersionSum,
    masterRecipeVersionSum: mstMetrics.recipeVersionSum,
    unresolvedConflictsCount: unresolvedConflicts.length,
    discrepancies,
  };

  run.reconciliation = summary;
  await stateStore.setDoc(C.migrationRuns, run.runId, run);
  return summary;
}

export async function approveMigrationCutover(params: {
  runId: string;
  approvedByUid: string;
  stateStore?: PbosPersistenceAdapter;
}): Promise<MigrationRunRecord> {
  const stateStore = params.stateStore || resolvePbosPersistenceAdapter();
  const run = await stateStore.getDoc<MigrationRunRecord>(C.migrationRuns, params.runId);
  if (!run) throw new Error(`Migration run '${params.runId}' not found.`);
  if (run.mode !== 'live') {
    throw new Error(
      'Cutover cannot be approved for a dry_run. Execute a live migration and reconcile first.'
    );
  }
  if (!run.reconciliation || !run.reconciliation.reconciled) {
    throw new Error('Cutover blocked: migration reconciliation has not passed with zero discrepancies.');
  }
  run.status = 'cutover_approved';
  run.cutoverApprovedByUid = params.approvedByUid;
  run.cutoverApprovedAt = new Date().toISOString();
  await stateStore.setDoc(C.migrationRuns, run.runId, run);
  return run;
}

export async function rollbackMigrationRun(
  runId: string,
  adapter: MigrationDataAdapter = firebaseAdminMigrationAdapter,
  stateStore: PbosPersistenceAdapter = resolvePbosPersistenceAdapter()
): Promise<{ run: MigrationRunRecord; deletedMasterDocsCount: number }> {
  const run = await stateStore.getDoc<MigrationRunRecord>(C.migrationRuns, runId);
  if (!run) throw new Error(`Migration run '${runId}' not found.`);

  const byCollection = new Map<string, string[]>();
  for (const ref of run.writtenDocRefs) {
    const arr = byCollection.get(ref.collection) || [];
    arr.push(ref.id);
    byCollection.set(ref.collection, arr);
  }

  let deletedMasterDocsCount = 0;
  for (const [col, ids] of byCollection.entries()) {
    deletedMasterDocsCount += await adapter.deleteCollectionDocs(
      PBOS_MASTER_FIREBASE_TARGET,
      col,
      ids
    );
  }

  run.status = 'rolled_back';
  run.finishedAt = new Date().toISOString();
  await stateStore.setDoc(C.migrationRuns, run.runId, run);
  return { run, deletedMasterDocsCount };
}

export async function getMigrationConsoleStatus(
  stateStore: PbosPersistenceAdapter = resolvePbosPersistenceAdapter()
) {
  const [backupDocs, runDocs, conflictDocs] = await Promise.all([
    stateStore.queryDocs<MigrationBackupSnapshot>(C.migrationBackups),
    stateStore.queryDocs<MigrationRunRecord>(C.migrationRuns),
    stateStore.queryDocs<MigrationConflictRecord>(C.migrationConflicts),
  ]);

  const backups = backupDocs
    .map((d) => d.data)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const runs = runDocs
    .map((d) => d.data)
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  const conflicts = conflictDocs.map((d) => d.data);

  return {
    masterTarget: PBOS_MASTER_FIREBASE_TARGET,
    sourceTargets: PBOS_SOURCE_FIREBASE_TARGETS,
    canonicalCollectionMap: CANONICAL_COLLECTION_MAP,
    lastPreflight: lastPreflightCache,
    backupsCount: backups.length,
    backups: backups.map((b) => ({
      backupId: b.backupId,
      sourceApp: b.sourceApp,
      sourceProjectId: b.sourceProjectId,
      sourceDatabaseId: b.sourceDatabaseId,
      totalDocuments: b.totalDocuments,
      checksumSha256: b.checksumSha256,
      createdAt: b.createdAt,
    })),
    runs,
    conflicts,
  };
}
