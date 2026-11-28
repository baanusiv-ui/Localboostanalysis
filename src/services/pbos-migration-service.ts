/**
 * Paanagam Business OS (PBOS) — Secure Firebase Consolidation & Migration Engine
 *
 * Retains the master Intelligence Firebase project:
 *   Project ID: gen-lang-client-0958063085
 *   Database:   ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7
 *
 * Existing read-only source databases (NEVER deleted or overwritten):
 *   POS:     cryptic-form-279508 / ai-studio-fe1fa3f9-6c42-491a-9794-17c6c0726ae3
 *   Website: gen-lang-client-0158762190 / ai-studio-cf7da1e1-7700-40d2-bc10-3afa6ecc57e6
 *   SOP:     gen-lang-client-0812588564 / (default)
 *
 * Capabilities:
 *  - Honest live IAM preflight probe (never fabricates access when PERMISSION_DENIED/NOT_FOUND)
 *  - Versioned read-only backup snapshots before any migration write
 *  - Idempotent migration preserving document IDs, timestamps, relationships, transaction history & media references
 *  - Full reconciliation of record counts, financial totals, inventory balances, and recipe versions
 *  - Administrator approval gate before cutover + deterministic rollback of newly migrated master records
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getApps, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { DEFAULT_PBOS_OUTLET_ID } from '../lib/pbos-rbac.ts';

export type MigrationSourceApp = 'pos' | 'website' | 'sop';

export interface FirebaseDbTarget {
  key: 'master' | MigrationSourceApp;
  label: string;
  projectId: string;
  databaseId: string;
  sourceRepository: string;
  collections: string[];
}

export const PBOS_MASTER_FIREBASE_TARGET: FirebaseDbTarget = {
  key: 'master',
  label: 'PBOS Master (Paanagam Intelligence)',
  projectId: 'gen-lang-client-0958063085',
  databaseId: 'ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7',
  sourceRepository: 'baanusiv-ui/Localboostanalysis',
  collections: [
    'pbosMigratedBills',
    'pbosMigratedOrders',
    'pbosMigratedInventory',
    'pbosMigratedRecipes',
    'pbosMigratedSops',
    'pbosMigratedWebsiteCatalogue',
  ],
};

export const PBOS_SOURCE_FIREBASE_TARGETS: Record<MigrationSourceApp, FirebaseDbTarget> = {
  pos: {
    key: 'pos',
    label: 'Paanagam POS Source',
    projectId: 'cryptic-form-279508',
    databaseId: 'ai-studio-fe1fa3f9-6c42-491a-9794-17c6c0726ae3',
    sourceRepository: 'baanusiv-ui/paanagam-ai-pos',
    collections: ['bills', 'orders', 'inventory', 'shifts', 'menuItems'],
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
    sourceRepository: 'UNVERIFIED_PRIVATE_AI_STUDIO_PROJECT',
    collections: ['recipes', 'sops', 'trainingChecklists', 'recipeMedia'],
  },
};

export interface MigrationDocumentRecord {
  id: string;
  collection: string;
  data: Record<string, unknown>;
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
  discrepancies: string[];
}

export interface MigrationRunRecord {
  runId: string;
  sourceApp: MigrationSourceApp;
  mode: 'dry_run' | 'live';
  status: 'completed' | 'failed' | 'rolled_back' | 'cutover_approved';
  backupId: string;
  outletId: string;
  migratedCount: number;
  skippedExistingCount: number;
  writtenDocRefs: Array<{ collection: string; id: string }>;
  reconciliation: ReconciliationSummary | null;
  cutoverApprovedByUid: string | null;
  cutoverApprovedAt: string | null;
  startedAt: string;
  finishedAt: string;
  error?: string | null;
}

const MIGRATION_STATE_DIR = path.resolve(process.cwd(), '.data');
const MIGRATION_STATE_FILE = path.join(MIGRATION_STATE_DIR, 'pbos-migration-state.json');

interface MigrationStore {
  backups: MigrationBackupSnapshot[];
  runs: MigrationRunRecord[];
  lastPreflight: Record<string, unknown> | null;
}

let cachedMigrationStore: MigrationStore | null = null;

function loadMigrationStore(): MigrationStore {
  if (cachedMigrationStore) return cachedMigrationStore;
  try {
    if (fs.existsSync(MIGRATION_STATE_FILE)) {
      cachedMigrationStore = JSON.parse(fs.readFileSync(MIGRATION_STATE_FILE, 'utf8')) as MigrationStore;
      return cachedMigrationStore;
    }
  } catch {
    // Ignore read error
  }
  cachedMigrationStore = { backups: [], runs: [], lastPreflight: null };
  return cachedMigrationStore;
}

function saveMigrationStore(store: MigrationStore): void {
  cachedMigrationStore = store;
  try {
    if (!fs.existsSync(MIGRATION_STATE_DIR)) {
      fs.mkdirSync(MIGRATION_STATE_DIR, { recursive: true });
    }
    fs.writeFileSync(MIGRATION_STATE_FILE, JSON.stringify(store, null, 2), 'utf8');
  } catch {
    // Non-fatal in ephemeral test mode
  }
}

export function resetMigrationStoreForTests(): void {
  cachedMigrationStore = { backups: [], runs: [], lastPreflight: null };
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
    return snap.docs.map((doc) => ({
      id: doc.id,
      collection,
      data: doc.data() as Record<string, unknown>,
    }));
  },
  async writeCollectionDocs(masterTarget, collection, docs) {
    if (docs.length === 0) return 0;
    const db = getTargetFirestore(masterTarget);
    let written = 0;
    for (const doc of docs) {
      await db.collection(collection).doc(doc.id).set(doc.data, { merge: true });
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

function mapSourceToMasterCollection(sourceApp: MigrationSourceApp, sourceCollection: string): string {
  return `pbos_migrated_${sourceApp}_${sourceCollection}`;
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

  const store = loadMigrationStore();
  store.lastPreflight = report;
  saveMigrationStore(store);
  return report;
}

export async function createSourceBackupSnapshot(
  sourceApp: MigrationSourceApp,
  adapter: MigrationDataAdapter = firebaseAdminMigrationAdapter
): Promise<MigrationBackupSnapshot> {
  const target = PBOS_SOURCE_FIREBASE_TARGETS[sourceApp];
  const collections: Record<string, MigrationDocumentRecord[]> = {};
  let totalDocuments = 0;

  for (const col of target.collections) {
    const docs = await adapter.readCollection(target, col);
    collections[col] = docs;
    totalDocuments += docs.length;
  }

  const serialized = JSON.stringify(collections);
  const checksumSha256 = crypto.createHash('sha256').update(serialized).digest('hex');
  const snapshot: MigrationBackupSnapshot = {
    backupId: `BKP-${sourceApp.toUpperCase()}-${Date.now()}`,
    sourceApp,
    sourceProjectId: target.projectId,
    sourceDatabaseId: target.databaseId,
    createdAt: new Date().toISOString(),
    totalDocuments,
    checksumSha256,
    collections,
  };

  const store = loadMigrationStore();
  store.backups = [snapshot, ...store.backups].slice(0, 20);
  saveMigrationStore(store);
  return snapshot;
}

export async function executeMigrationRun(params: {
  sourceApp: MigrationSourceApp;
  mode: 'dry_run' | 'live';
  outletId?: string;
  adapter?: MigrationDataAdapter;
}): Promise<MigrationRunRecord> {
  const adapter = params.adapter || firebaseAdminMigrationAdapter;
  const outletId = params.outletId || DEFAULT_PBOS_OUTLET_ID;
  const target = PBOS_SOURCE_FIREBASE_TARGETS[params.sourceApp];
  const startedAt = new Date().toISOString();

  // Always create a verified non-destructive backup snapshot first
  const backup = await createSourceBackupSnapshot(params.sourceApp, adapter);
  const runId = `MIG-${params.sourceApp.toUpperCase()}-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const writtenDocRefs: Array<{ collection: string; id: string }> = [];
  let migratedCount = 0;
  let skippedExistingCount = 0;

  try {
    for (const [sourceCol, docs] of Object.entries(backup.collections)) {
      const masterCol = mapSourceToMasterCollection(params.sourceApp, sourceCol);
      const existingMaster = await adapter
        .readCollection(PBOS_MASTER_FIREBASE_TARGET, masterCol)
        .catch(() => []);
      const existingIds = new Set(existingMaster.map((d) => d.id));

      const transformed: MigrationDocumentRecord[] = [];
      for (const doc of docs) {
        if (existingIds.has(doc.id)) {
          skippedExistingCount += 1;
          continue;
        }
        transformed.push({
          id: doc.id, // Preserve original document ID
          collection: masterCol,
          data: {
            ...doc.data,
            // Preserve original timestamps, relationships, transaction history, media references
            _pbosMigration: {
              runId,
              backupId: backup.backupId,
              sourceApp: params.sourceApp,
              sourceProjectId: target.projectId,
              sourceDatabaseId: target.databaseId,
              sourceCollection: sourceCol,
              originalDocId: doc.id,
              outletId: String(doc.data.outletId || outletId),
              migratedAt: startedAt,
            },
          },
        });
      }

      if (params.mode === 'live' && transformed.length > 0) {
        await adapter.writeCollectionDocs(PBOS_MASTER_FIREBASE_TARGET, masterCol, transformed);
        for (const item of transformed) {
          writtenDocRefs.push({ collection: masterCol, id: item.id });
        }
      }
      migratedCount += transformed.length;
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
      writtenDocRefs,
      reconciliation: null,
      cutoverApprovedByUid: null,
      cutoverApprovedAt: null,
      startedAt,
      finishedAt: new Date().toISOString(),
    };

    const store = loadMigrationStore();
    store.runs = [run, ...store.runs].slice(0, 50);
    saveMigrationStore(store);
    return run;
  } catch (err: any) {
    const failedRun: MigrationRunRecord = {
      runId,
      sourceApp: params.sourceApp,
      mode: params.mode,
      status: 'failed',
      backupId: backup.backupId,
      outletId,
      migratedCount,
      skippedExistingCount,
      writtenDocRefs,
      reconciliation: null,
      cutoverApprovedByUid: null,
      cutoverApprovedAt: null,
      startedAt,
      finishedAt: new Date().toISOString(),
      error: String(err?.message || 'Migration failed'),
    };
    const store = loadMigrationStore();
    store.runs = [failedRun, ...store.runs].slice(0, 50);
    saveMigrationStore(store);
    return failedRun;
  }
}

export async function reconcileMigrationRun(
  runId: string,
  adapter: MigrationDataAdapter = firebaseAdminMigrationAdapter
): Promise<ReconciliationSummary> {
  const store = loadMigrationStore();
  const run = store.runs.find((r) => r.runId === runId);
  if (!run) {
    throw new Error(`Migration run '${runId}' not found.`);
  }
  const backup = store.backups.find((b) => b.backupId === run.backupId);
  if (!backup) {
    throw new Error(`Backup snapshot '${run.backupId}' for run '${runId}' not found.`);
  }

  const sourceDocs: MigrationDocumentRecord[] = [];
  const masterDocs: MigrationDocumentRecord[] = [];

  for (const [sourceCol, docs] of Object.entries(backup.collections)) {
    sourceDocs.push(...docs);
    const masterCol = mapSourceToMasterCollection(run.sourceApp, sourceCol);
    const mDocs = await adapter.readCollection(PBOS_MASTER_FIREBASE_TARGET, masterCol);
    masterDocs.push(...mDocs);
  }

  const srcMetrics = summarizeReconciliationMetrics(sourceDocs);
  const mstMetrics = summarizeReconciliationMetrics(masterDocs);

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
    discrepancies,
  };

  run.reconciliation = summary;
  saveMigrationStore(store);
  return summary;
}

export function approveMigrationCutover(params: {
  runId: string;
  approvedByUid: string;
}): MigrationRunRecord {
  const store = loadMigrationStore();
  const run = store.runs.find((r) => r.runId === params.runId);
  if (!run) throw new Error(`Migration run '${params.runId}' not found.`);
  if (run.mode !== 'live') {
    throw new Error('Cutover cannot be approved for a dry_run. Execute a live migration and reconcile first.');
  }
  if (!run.reconciliation || !run.reconciliation.reconciled) {
    throw new Error('Cutover blocked: migration reconciliation has not passed with zero discrepancies.');
  }
  run.status = 'cutover_approved';
  run.cutoverApprovedByUid = params.approvedByUid;
  run.cutoverApprovedAt = new Date().toISOString();
  saveMigrationStore(store);
  return run;
}

export async function rollbackMigrationRun(
  runId: string,
  adapter: MigrationDataAdapter = firebaseAdminMigrationAdapter
): Promise<{ run: MigrationRunRecord; deletedMasterDocsCount: number }> {
  const store = loadMigrationStore();
  const run = store.runs.find((r) => r.runId === runId);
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
  saveMigrationStore(store);
  return { run, deletedMasterDocsCount };
}

export function getMigrationConsoleStatus() {
  const store = loadMigrationStore();
  return {
    masterTarget: PBOS_MASTER_FIREBASE_TARGET,
    sourceTargets: PBOS_SOURCE_FIREBASE_TARGETS,
    lastPreflight: store.lastPreflight,
    backupsCount: store.backups.length,
    backups: store.backups.map((b) => ({
      backupId: b.backupId,
      sourceApp: b.sourceApp,
      sourceProjectId: b.sourceProjectId,
      sourceDatabaseId: b.sourceDatabaseId,
      totalDocuments: b.totalDocuments,
      checksumSha256: b.checksumSha256,
      createdAt: b.createdAt,
    })),
    runs: store.runs,
  };
}
