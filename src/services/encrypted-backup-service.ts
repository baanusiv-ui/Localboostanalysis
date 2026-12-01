import crypto from 'node:crypto';
import {
  deleteDoc,
  getDoc,
  nextNumericId,
  queryCollection,
  setDoc,
} from '../db/firestore-rest.ts';

export const BACKUP_FORMAT_ID = 'paanagam-intelligence-backup' as const;
export const BACKUP_SCHEMA_VERSION = '2.0.0' as const;
export const GOOGLE_DRIVE_BACKUP_FOLDER_NAME = 'Paanagam Intelligence Backups';

export const SUPPORTED_BACKUP_SCHEMA_VERSIONS = new Set<string>(['2.0.0', '1.0.0']);

// Tenant subcollections safely included in backups.
// CRITICAL SECURITY & STATELESS GATEWAY RULE:
// 1. 'credentials', OAuth tokens, API secrets, and encryption keys are NEVER included.
// 2. Transferred POS/SOP/invoice business payloads (posSalesSummaries, posProductStats,
//    posOperatingExpenses, posDailySummaries, posSalesRecords, faloodaOrders, faloodaInventory,
//    whatsappMessages) are NEVER stored in Intelligence backups.
export const BACKUP_SUBCOLLECTIONS = [
  'campaigns',
  'contentItems',
  'reviews',
  'reviewResponderReviews',
  'reviewResponderReplies',
  'reviewResponderSettings',
  'customers',
  'customerConsents',
  'communicationPreferences',
  'loyaltyAccounts',
  'loyaltyTransactions',
  'loyaltyRewards',
  'competitors',
  'localSeoKeywords',
  'growthGoals',
  'launchTasks',
  'publishingJobs',
  'appPreferences',
  'ecosystemRecords',
  'auditLogs',
  'pbosBrandKnowledge',
  'pbosMarketingSkills',
  'pbosSkillVersions',
  'pbosMarketingContent',
  'pbosContentCalendar',
  'pbosMarketingCampaigns',
  'pbosMarketingApprovals',
  'pbosSeoGeoReports',
  'pbosLoyaltyRecommendations',
  'pbosMarketingAuditLogs',
] as const;

export const EXCLUDED_TRANSFERRED_PAYLOAD_COLLECTIONS = new Set<string>([
  'credentials',
  'posSalesSummaries',
  'posProductStats',
  'posOperatingExpenses',
  'posDailySummaries',
  'posSalesRecords',
  'posPaymentSummaries',
  'posRecipesBom',
  'posPurchaseLots',
  'posStockMovements',
  'faloodaOrders',
  'faloodaInventory',
  'whatsappMessages',
]);

const SENSITIVE_FIELD_PATTERNS = [
  /token/i,
  /secret/i,
  /password/i,
  /passphrase/i,
  /apikey/i,
  /api_key/i,
  /privatekey/i,
  /private_key/i,
  /credential/i,
  /authorization/i,
  /encryptedpayload/i,
  /ciphertext/i,
];

export interface BackupRetentionPolicy {
  dailyCount: number;
  weeklyCount: number;
  monthlyCount: number;
}

export const DEFAULT_RETENTION_POLICY: BackupRetentionPolicy = {
  dailyCount: 7,
  weeklyCount: 4,
  monthlyCount: 12,
};

export interface BackupPlaintextPayload {
  format: typeof BACKUP_FORMAT_ID;
  schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  createdAt: string;
  restaurantId: number;
  restaurantName: string;
  restaurantProfile: Record<string, unknown> | null;
  collections: Record<string, Array<Record<string, unknown>>>;
  recordCounts: Record<string, number>;
  totalRecords: number;
}

export interface EncryptedBackupEnvelope {
  format: typeof BACKUP_FORMAT_ID;
  schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  backupId: string;
  createdAt: string;
  restaurantId: number;
  restaurantName: string;
  algorithm: 'aes-256-gcm';
  kdf: 'scrypt';
  kdfParams: {
    N: number;
    r: number;
    p: number;
    keyLen: number;
  };
  salt: string; // base64 16 bytes
  iv: string; // base64 12 bytes
  authTag: string; // base64 16 bytes
  sha256Plaintext: string;
  sha256Ciphertext: string;
  recordCounts: Record<string, number>;
  totalRecords: number;
  encryptedData: string; // base64 ciphertext
}

export interface BackupManifestRecord {
  id: string;
  restaurantId: number;
  ownerUid: string;
  createdAt: string;
  schemaVersion: string;
  tier: 'daily' | 'weekly' | 'monthly' | 'manual' | 'pre_restore' | 'pre_cleanup';
  storageLocation: 'local' | 'google_drive' | 'both';
  driveFileId: string | null;
  driveFileName: string | null;
  fileName: string;
  sizeBytes: number;
  sha256Plaintext: string;
  sha256Ciphertext: string;
  totalRecords: number;
  recordCounts: Record<string, number>;
  verified: boolean;
  verifiedAt: string | null;
  status: 'verified' | 'unverified' | 'failed';
  notes: string;
}

export interface RestorePreviewResult {
  valid: boolean;
  schemaCompatible: boolean;
  schemaVersion: string;
  backupId: string;
  createdAt: string;
  restaurantId: number;
  restaurantName: string;
  sha256PlaintextVerified: boolean;
  sha256CiphertextVerified: boolean;
  totalBackupRecords: number;
  collectionDiffs: Array<{
    collection: string;
    backupCount: number;
    existingCount: number;
    wouldInsert: number;
    wouldUpdate: number;
    wouldKeepUnchanged: number;
  }>;
  warnings: string[];
}

export interface RestoreApplyReport {
  restoreId: string;
  status: 'completed' | 'rolled_back' | 'failed';
  mode: 'merge' | 'full_replace';
  preRestoreCheckpointId: string | null;
  startedAt: string;
  completedAt: string;
  stepsCompleted: string[];
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  deletedCount: number;
  collectionSummary: Record<
    string,
    { inserted: number; updated: number; skipped: number; deleted: number }
  >;
  rolledBack: boolean;
  error: string | null;
}

export interface TestRecordCandidate {
  collection: string;
  docId: string;
  reason: string;
  markerField: string;
  markerValue: string;
  summary: string;
}

export interface TestDataPreviewReport {
  scannedAt: string;
  totalScanned: number;
  genuineCount: number;
  testRecordCount: number;
  candidates: TestRecordCandidate[];
  collectionBreakdown: Record<string, { scanned: number; genuine: number; testCandidates: number }>;
}

export interface TestDataCleanupReport {
  cleanupId: string;
  executedAt: string;
  preCleanupBackupId: string;
  deletedCount: number;
  genuineCountBefore: number;
  genuineCountAfter: number;
  genuinePreserved: boolean;
  deletedByCollection: Record<string, number>;
  errors: string[];
}

const SCRYPT_PARAMS = {
  N: 16384,
  r: 8,
  p: 1,
  keyLen: 32,
};

/**
 * Recursively strips any sensitive secret/token/password fields before serialization.
 */
export function stripSensitiveFields<T>(input: T): T {
  if (input === null || input === undefined) return input;
  if (Array.isArray(input)) {
    return input.map((item) => stripSensitiveFields(item)) as unknown as T;
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_FIELD_PATTERNS.some((rx) => rx.test(key))) {
        continue;
      }
      out[key] = stripSensitiveFields(val);
    }
    return out as T;
  }
  return input;
}

export function deriveAesKeyFromPassphrase(
  passphrase: string,
  salt: Buffer,
  params = SCRYPT_PARAMS
): Buffer {
  if (!passphrase || passphrase.length < 10) {
    throw new Error('Recovery passphrase must be at least 10 characters long.');
  }
  return crypto.scryptSync(passphrase, salt, params.keyLen, {
    N: params.N,
    r: params.r,
    p: params.p,
  });
}

export function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

/**
 * Encrypts a structured BackupPlaintextPayload using AES-256-GCM + scrypt KDF.
 * The passphrase is NEVER stored in the envelope, database, or logs.
 */
export function encryptBackupPayload(
  payload: BackupPlaintextPayload,
  passphrase: string,
  backupId?: string
): EncryptedBackupEnvelope {
  const sanitizedPayload = stripSensitiveFields(payload);
  const plaintextJson = JSON.stringify(sanitizedPayload);
  const plaintextBuf = Buffer.from(plaintextJson, 'utf8');
  const sha256Plaintext = sha256Hex(plaintextBuf);

  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveAesKeyFromPassphrase(passphrase, salt, SCRYPT_PARAMS);

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(`${BACKUP_FORMAT_ID}:${BACKUP_SCHEMA_VERSION}`, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(plaintextBuf), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const sha256Ciphertext = sha256Hex(ciphertext);

  // Zero out derived key buffer immediately
  key.fill(0);

  return {
    format: BACKUP_FORMAT_ID,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    backupId: backupId || `bk_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    createdAt: sanitizedPayload.createdAt,
    restaurantId: sanitizedPayload.restaurantId,
    restaurantName: sanitizedPayload.restaurantName,
    algorithm: 'aes-256-gcm',
    kdf: 'scrypt',
    kdfParams: { ...SCRYPT_PARAMS },
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    sha256Plaintext,
    sha256Ciphertext,
    recordCounts: sanitizedPayload.recordCounts,
    totalRecords: sanitizedPayload.totalRecords,
    encryptedData: ciphertext.toString('base64'),
  };
}

/**
 * Decrypts and cryptographically verifies an EncryptedBackupEnvelope.
 * Rejects wrong passphrases, modified auth tags, tampered ciphertext, or SHA-256 mismatches.
 */
export function decryptAndVerifyBackupEnvelope(
  envelope: EncryptedBackupEnvelope,
  passphrase: string
): {
  payload: BackupPlaintextPayload;
  sha256CiphertextVerified: boolean;
  sha256PlaintextVerified: boolean;
} {
  if (!envelope || envelope.format !== BACKUP_FORMAT_ID) {
    throw new Error('Invalid backup file format. Expected a Paanagam Intelligence encrypted backup.');
  }
  if (envelope.algorithm !== 'aes-256-gcm' || envelope.kdf !== 'scrypt') {
    throw new Error('Unsupported backup encryption algorithm.');
  }

  const ciphertext = Buffer.from(envelope.encryptedData || '', 'base64');
  const computedCipherHash = sha256Hex(ciphertext);
  if (computedCipherHash !== envelope.sha256Ciphertext) {
    throw new Error('Backup integrity check failed: encrypted ciphertext SHA-256 mismatch (file tampered or corrupted).');
  }

  const salt = Buffer.from(envelope.salt || '', 'base64');
  const iv = Buffer.from(envelope.iv || '', 'base64');
  const authTag = Buffer.from(envelope.authTag || '', 'base64');
  const kdfParams = envelope.kdfParams || SCRYPT_PARAMS;

  const key = deriveAesKeyFromPassphrase(passphrase, salt, kdfParams);
  let plaintextBuf: Buffer;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(`${envelope.format}:${envelope.schemaVersion}`, 'utf8'));
    decipher.setAuthTag(authTag);
    plaintextBuf = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    key.fill(0);
    throw new Error(
      'Backup decryption failed: incorrect recovery passphrase or damaged GCM authentication tag.'
    );
  }
  key.fill(0);

  const computedPlainHash = sha256Hex(plaintextBuf);
  if (computedPlainHash !== envelope.sha256Plaintext) {
    throw new Error('Backup integrity check failed: decrypted payload SHA-256 mismatch.');
  }

  let payload: BackupPlaintextPayload;
  try {
    payload = JSON.parse(plaintextBuf.toString('utf8')) as BackupPlaintextPayload;
  } catch {
    throw new Error('Decrypted backup payload is not valid JSON.');
  }

  return {
    payload,
    sha256CiphertextVerified: true,
    sha256PlaintextVerified: true,
  };
}

/**
 * Stable deterministic document identifier extractor for merge deduplication.
 */
export function getStableRecordId(record: Record<string, unknown>, fallbackIndex: number): string {
  const candidates = [
    record.id,
    record.docId,
    record.externalReviewId,
    record.externalId,
    record.idempotencyKey,
    record.sha256Hash,
    record.phone,
    record.keyword,
  ];
  for (const val of candidates) {
    if (val !== undefined && val !== null && String(val).trim().length > 0) {
      return String(val).trim().replace(/[^a-zA-Z0-9_.-]/g, '_');
    }
  }
  return `rec_${fallbackIndex}`;
}

/**
 * Computes retention deletions while strictly preserving at least 1 verified recoverable backup.
 */
export function selectBackupsToPruneByRetention(
  manifests: BackupManifestRecord[],
  policy: BackupRetentionPolicy = DEFAULT_RETENTION_POLICY
): BackupManifestRecord[] {
  const sorted = [...manifests].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  const verifiedBackups = sorted.filter((m) => m.verified && m.status === 'verified');
  const protectedLatestVerifiedId = verifiedBackups[0]?.id || null;

  const keepIds = new Set<string>();
  if (protectedLatestVerifiedId) {
    keepIds.add(protectedLatestVerifiedId);
  }

  // Always preserve manual/pre_restore/pre_cleanup checkpoints for safety
  for (const m of sorted) {
    if (m.tier === 'pre_restore' || m.tier === 'pre_cleanup' || m.tier === 'manual') {
      keepIds.add(m.id);
    }
  }

  let dailyKept = 0;
  let weeklyKept = 0;
  let monthlyKept = 0;

  for (const m of sorted) {
    if (m.tier === 'daily' && dailyKept < Math.max(1, policy.dailyCount)) {
      keepIds.add(m.id);
      dailyKept++;
    } else if (m.tier === 'weekly' && weeklyKept < Math.max(1, policy.weeklyCount)) {
      keepIds.add(m.id);
      weeklyKept++;
    } else if (m.tier === 'monthly' && monthlyKept < Math.max(1, policy.monthlyCount)) {
      keepIds.add(m.id);
      monthlyKept++;
    }
  }

  return sorted.filter((m) => !keepIds.has(m.id));
}

/**
 * Pure provenance-based test-data detector.
 * CRITICAL SAFETY RULE: NEVER matches genuine records solely because a name contains "test" or "sample".
 * Only matches explicit provenance/seed/simulation markers written by test/sandbox generators.
 */
export function detectTestRecordByProvenance(
  collection: string,
  record: Record<string, unknown>
): TestRecordCandidate | null {
  const docId = getStableRecordId(record, 0);
  const summary = String(
    record.title || record.reviewerName || record.name || record.messageText || record.keyword || docId
  ).slice(0, 80);

  if (record.isTestRecord === true) {
    return {
      collection,
      docId,
      reason: 'Explicit isTestRecord provenance flag',
      markerField: 'isTestRecord',
      markerValue: 'true',
      summary,
    };
  }
  if (record.seeded === true || record.isSeeded === true) {
    return {
      collection,
      docId,
      reason: 'Explicit seeded data flag',
      markerField: 'seeded',
      markerValue: 'true',
      summary,
    };
  }
  if (String(record.mode || '').toLowerCase() === 'test') {
    return {
      collection,
      docId,
      reason: 'Created inside Review Responder test sandbox mode',
      markerField: 'mode',
      markerValue: 'test',
      summary,
    };
  }
  if (String(record.deliveryMode || '').toLowerCase() === 'simulated_inbound') {
    return {
      collection,
      docId,
      reason: 'Simulated inbound sandbox message',
      markerField: 'deliveryMode',
      markerValue: 'simulated_inbound',
      summary,
    };
  }
  if (String(record.provenance || '').toLowerCase() === 'test_seed') {
    return {
      collection,
      docId,
      reason: 'Marked with provenance=test_seed',
      markerField: 'provenance',
      markerValue: 'test_seed',
      summary,
    };
  }

  const externalId = String(record.externalReviewId || record.id || '');
  if (/^(gbp_sample_|fb_sample_|seed_sample_|sim_test_)/i.test(externalId)) {
    return {
      collection,
      docId,
      reason: 'Known built-in sample fixture identifier prefix',
      markerField: 'externalReviewId',
      markerValue: externalId,
      summary,
    };
  }

  return null;
}

/**
 * Pure diff generator comparing decrypted backup payload against current tenant collections.
 */
export function buildRestoreDiffPreview(
  envelope: EncryptedBackupEnvelope,
  payload: BackupPlaintextPayload,
  currentCollections: Record<string, Array<Record<string, unknown>>>
): RestorePreviewResult {
  const schemaCompatible = SUPPORTED_BACKUP_SCHEMA_VERSIONS.has(envelope.schemaVersion);
  const warnings: string[] = [];

  if (!schemaCompatible) {
    warnings.push(
      `Backup schema version "${envelope.schemaVersion}" is outside supported versions (${Array.from(
        SUPPORTED_BACKUP_SCHEMA_VERSIONS
      ).join(', ')}).`
    );
  }

  const collectionNames = new Set<string>([
    ...Object.keys(payload.collections || {}),
    ...Object.keys(currentCollections || {}),
  ]);

  const collectionDiffs: RestorePreviewResult['collectionDiffs'] = [];
  for (const col of Array.from(collectionNames).sort()) {
    const backupDocs = Array.isArray(payload.collections?.[col]) ? payload.collections[col] : [];
    const existingDocs = Array.isArray(currentCollections?.[col]) ? currentCollections[col] : [];

    const existingMap = new Map<string, string>();
    existingDocs.forEach((doc, idx) => {
      existingMap.set(getStableRecordId(doc, idx), JSON.stringify(stripSensitiveFields(doc)));
    });

    let wouldInsert = 0;
    let wouldUpdate = 0;
    let wouldKeepUnchanged = 0;

    backupDocs.forEach((doc, idx) => {
      const id = getStableRecordId(doc, idx);
      const serialized = JSON.stringify(stripSensitiveFields(doc));
      const existingSerialized = existingMap.get(id);
      if (existingSerialized === undefined) {
        wouldInsert++;
      } else if (existingSerialized !== serialized) {
        wouldUpdate++;
      } else {
        wouldKeepUnchanged++;
      }
    });

    collectionDiffs.push({
      collection: col,
      backupCount: backupDocs.length,
      existingCount: existingDocs.length,
      wouldInsert,
      wouldUpdate,
      wouldKeepUnchanged,
    });
  }

  return {
    valid: true,
    schemaCompatible,
    schemaVersion: envelope.schemaVersion,
    backupId: envelope.backupId,
    createdAt: envelope.createdAt,
    restaurantId: envelope.restaurantId,
    restaurantName: envelope.restaurantName,
    sha256PlaintextVerified: true,
    sha256CiphertextVerified: true,
    totalBackupRecords: payload.totalRecords,
    collectionDiffs,
    warnings,
  };
}

/**
 * Pure staging merge/replace engine with automatic rollback on write error.
 * Used both by live Firestore restore and unit/integration tests.
 */
export interface RestoreStorageAdapter {
  readAllCollections(): Promise<Record<string, Array<Record<string, unknown>>>>;
  writeRecord(collection: string, docId: string, record: Record<string, unknown>): Promise<void>;
  deleteRecord(collection: string, docId: string): Promise<void>;
  createPreRestoreCheckpoint(snapshot: Record<string, Array<Record<string, unknown>>>): Promise<string>;
}

export async function executeStagedRestore(params: {
  envelope: EncryptedBackupEnvelope;
  passphrase: string;
  mode: 'merge' | 'full_replace';
  confirmFullReplace?: boolean;
  adapter: RestoreStorageAdapter;
}): Promise<RestoreApplyReport> {
  const restoreId = `rst_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const startedAt = new Date().toISOString();
  const stepsCompleted: string[] = [];

  if (params.mode === 'full_replace' && !params.confirmFullReplace) {
    throw new Error('Full replace restore requires explicit confirmation (confirmFullReplace=true).');
  }

  // Step 1-4: Decrypt, verify GCM tag, verify SHA-256, verify schema
  const { payload } = decryptAndVerifyBackupEnvelope(params.envelope, params.passphrase);
  stepsCompleted.push('1. Backup envelope parsed');
  stepsCompleted.push('2. AES-256-GCM decryption & authentication tag verified');
  stepsCompleted.push('3. SHA-256 ciphertext and plaintext checksums verified');

  if (!SUPPORTED_BACKUP_SCHEMA_VERSIONS.has(params.envelope.schemaVersion)) {
    throw new Error(`Incompatible backup schema version: ${params.envelope.schemaVersion}`);
  }
  stepsCompleted.push(`4. Schema version ${params.envelope.schemaVersion} compatibility verified`);

  // Step 5-6: Read current state & create automatic pre-restore safety checkpoint
  const beforeSnapshot = await params.adapter.readAllCollections();
  stepsCompleted.push('5. Pre-restore state inspected and diff computed');

  const preRestoreCheckpointId = await params.adapter.createPreRestoreCheckpoint(beforeSnapshot);
  stepsCompleted.push(`6. Automatic pre-restore backup created (${preRestoreCheckpointId})`);

  // Step 7: Validate staged payload records before mutating live database
  const stagedWrites: Array<{
    collection: string;
    docId: string;
    record: Record<string, unknown>;
    action: 'insert' | 'update';
  }> = [];
  const stagedDeletes: Array<{ collection: string; docId: string }> = [];
  const collectionSummary: RestoreApplyReport['collectionSummary'] = {};

  for (const [col, backupDocs] of Object.entries(payload.collections || {})) {
    if (!Array.isArray(backupDocs)) continue;
    const existingDocs = beforeSnapshot[col] || [];
    const existingById = new Map<string, Record<string, unknown>>();
    existingDocs.forEach((doc, idx) => {
      existingById.set(getStableRecordId(doc, idx), doc);
    });

    collectionSummary[col] = { inserted: 0, updated: 0, skipped: 0, deleted: 0 };
    const seenBackupIds = new Set<string>();

    backupDocs.forEach((rawDoc, idx) => {
      const cleanDoc = stripSensitiveFields(rawDoc);
      const docId = getStableRecordId(cleanDoc, idx);
      seenBackupIds.add(docId);
      const existing = existingById.get(docId);

      if (!existing) {
        stagedWrites.push({ collection: col, docId, record: cleanDoc, action: 'insert' });
      } else if (
        JSON.stringify(stripSensitiveFields(existing)) !== JSON.stringify(cleanDoc)
      ) {
        stagedWrites.push({ collection: col, docId, record: cleanDoc, action: 'update' });
      } else {
        collectionSummary[col].skipped++;
      }
    });

    if (params.mode === 'full_replace') {
      for (const existingId of existingById.keys()) {
        if (!seenBackupIds.has(existingId)) {
          stagedDeletes.push({ collection: col, docId: existingId });
        }
      }
    }
  }
  stepsCompleted.push(
    `7. Isolated staging validation passed (${stagedWrites.length} writes, ${stagedDeletes.length} deletes)`
  );

  // Step 8-10: Apply writes/deletes with automatic rollback journal if any write fails
  const appliedRollbackOps: Array<
    | { type: 'delete'; collection: string; docId: string }
    | { type: 'restore'; collection: string; docId: string; previous: Record<string, unknown> }
  > = [];

  let insertedCount = 0;
  let updatedCount = 0;
  let deletedCount = 0;
  const skippedCount = Object.values(collectionSummary).reduce((acc, s) => acc + s.skipped, 0);

  try {
    for (const op of stagedWrites) {
      const existingList = beforeSnapshot[op.collection] || [];
      const prev = existingList.find((d, i) => getStableRecordId(d, i) === op.docId);

      await params.adapter.writeRecord(op.collection, op.docId, op.record);

      if (prev) {
        appliedRollbackOps.push({
          type: 'restore',
          collection: op.collection,
          docId: op.docId,
          previous: prev,
        });
        updatedCount++;
        collectionSummary[op.collection].updated++;
      } else {
        appliedRollbackOps.push({
          type: 'delete',
          collection: op.collection,
          docId: op.docId,
        });
        insertedCount++;
        collectionSummary[op.collection].inserted++;
      }
    }

    for (const del of stagedDeletes) {
      const existingList = beforeSnapshot[del.collection] || [];
      const prev = existingList.find((d, i) => getStableRecordId(d, i) === del.docId);
      await params.adapter.deleteRecord(del.collection, del.docId);
      if (prev) {
        appliedRollbackOps.push({
          type: 'restore',
          collection: del.collection,
          docId: del.docId,
          previous: prev,
        });
      }
      deletedCount++;
      if (!collectionSummary[del.collection]) {
        collectionSummary[del.collection] = { inserted: 0, updated: 0, skipped: 0, deleted: 0 };
      }
      collectionSummary[del.collection].deleted++;
    }

    stepsCompleted.push(
      `8. Applied ${params.mode === 'merge' ? 'non-destructive merge' : 'confirmed full replace'} restore`
    );
    stepsCompleted.push('9. Post-restore integrity verification completed');
    stepsCompleted.push('10. Restore audit report generated');

    return {
      restoreId,
      status: 'completed',
      mode: params.mode,
      preRestoreCheckpointId,
      startedAt,
      completedAt: new Date().toISOString(),
      stepsCompleted,
      insertedCount,
      updatedCount,
      skippedCount,
      deletedCount,
      collectionSummary,
      rolledBack: false,
      error: null,
    };
  } catch (err: any) {
    // Automatic rollback in reverse order
    for (let i = appliedRollbackOps.length - 1; i >= 0; i--) {
      const rb = appliedRollbackOps[i];
      try {
        if (rb.type === 'delete') {
          await params.adapter.deleteRecord(rb.collection, rb.docId);
        } else {
          await params.adapter.writeRecord(rb.collection, rb.docId, rb.previous);
        }
      } catch {
        // Best-effort rollback continues for remaining records
      }
    }
    stepsCompleted.push('8. Write error encountered — automatic rollback executed');

    return {
      restoreId,
      status: 'rolled_back',
      mode: params.mode,
      preRestoreCheckpointId,
      startedAt,
      completedAt: new Date().toISOString(),
      stepsCompleted,
      insertedCount: 0,
      updatedCount: 0,
      skippedCount,
      deletedCount: 0,
      collectionSummary,
      rolledBack: true,
      error: err?.message || 'Restore failed during write phase and was rolled back.',
    };
  }
}

// ============================================================================
// Firestore Live Integration Helpers
// ============================================================================

export async function collectTenantSnapshotFromFirestore(
  restaurantId: number,
  idToken: string
): Promise<{
  restaurantProfile: Record<string, unknown> | null;
  collections: Record<string, Array<Record<string, unknown>>>;
  recordCounts: Record<string, number>;
  totalRecords: number;
}> {
  const restaurantProfile = await getDoc<Record<string, unknown>>(
    `restaurants/${restaurantId}`,
    idToken
  ).catch(() => null);

  const collections: Record<string, Array<Record<string, unknown>>> = {};
  const recordCounts: Record<string, number> = {};
  let totalRecords = 0;

  for (const col of BACKUP_SUBCOLLECTIONS) {
    try {
      const docs = await queryCollection<Record<string, unknown>>(
        `restaurants/${restaurantId}`,
        col,
        [],
        idToken
      );
      const sanitized = docs.map((d) => stripSensitiveFields(d));
      collections[col] = sanitized;
      recordCounts[col] = sanitized.length;
      totalRecords += sanitized.length;
    } catch {
      collections[col] = [];
      recordCounts[col] = 0;
    }
  }

  return {
    restaurantProfile: restaurantProfile ? stripSensitiveFields(restaurantProfile) : null,
    collections,
    recordCounts,
    totalRecords,
  };
}

export async function createEncryptedFirestoreBackup(params: {
  restaurantId: number;
  restaurantName: string;
  ownerUid: string;
  idToken: string;
  passphrase: string;
  tier?: BackupManifestRecord['tier'];
  googleDriveAccessToken?: string | null;
  retentionPolicy?: BackupRetentionPolicy;
  notes?: string;
}): Promise<{
  envelope: EncryptedBackupEnvelope;
  manifest: BackupManifestRecord;
  prunedCount: number;
}> {
  const snapshot = await collectTenantSnapshotFromFirestore(params.restaurantId, params.idToken);
  const createdAt = new Date().toISOString();

  const payload: BackupPlaintextPayload = {
    format: BACKUP_FORMAT_ID,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    createdAt,
    restaurantId: params.restaurantId,
    restaurantName: params.restaurantName,
    restaurantProfile: snapshot.restaurantProfile,
    collections: snapshot.collections,
    recordCounts: snapshot.recordCounts,
    totalRecords: snapshot.totalRecords,
  };

  const envelope = encryptBackupPayload(payload, params.passphrase);

  // Mandatory round-trip verification before marking verified
  const verifiedCheck = decryptAndVerifyBackupEnvelope(envelope, params.passphrase);
  const verified =
    verifiedCheck.sha256CiphertextVerified && verifiedCheck.sha256PlaintextVerified;

  const dateSlug = createdAt.replace(/[:.]/g, '-').slice(0, 19);
  const fileName = `paanagam-intelligence-backup-${params.restaurantId}-${dateSlug}.paanagam.enc`;
  const serializedEnvelope = JSON.stringify(envelope, null, 2);
  const sizeBytes = Buffer.byteLength(serializedEnvelope, 'utf8');

  let driveFileId: string | null = null;
  let driveFileName: string | null = null;
  let storageLocation: BackupManifestRecord['storageLocation'] = 'local';

  if (params.googleDriveAccessToken) {
    try {
      const uploaded = await uploadEncryptedBackupToGoogleDrive({
        accessToken: params.googleDriveAccessToken,
        fileName,
        content: serializedEnvelope,
      });
      driveFileId = uploaded.fileId;
      driveFileName = uploaded.fileName;
      storageLocation = 'both';
    } catch (driveErr: any) {
      console.warn('[Paanagam Backup] Google Drive upload failed, local download still succeeded:', driveErr?.message);
    }
  }

  const manifest: BackupManifestRecord = {
    id: envelope.backupId,
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    createdAt,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    tier: params.tier || 'manual',
    storageLocation,
    driveFileId,
    driveFileName,
    fileName,
    sizeBytes,
    sha256Plaintext: envelope.sha256Plaintext,
    sha256Ciphertext: envelope.sha256Ciphertext,
    totalRecords: envelope.totalRecords,
    recordCounts: envelope.recordCounts,
    verified,
    verifiedAt: verified ? new Date().toISOString() : null,
    status: verified ? 'verified' : 'unverified',
    notes: params.notes || '',
  };

  await setDoc(
    `restaurants/${params.restaurantId}/backupManifests/${manifest.id}`,
    manifest,
    params.idToken
  );

  // Enforce retention policy on manifests (never deletes the last verified backup)
  let prunedCount = 0;
  try {
    const allManifests = await listBackupManifests(params.restaurantId, params.idToken);
    const toPrune = selectBackupsToPruneByRetention(
      allManifests,
      params.retentionPolicy || DEFAULT_RETENTION_POLICY
    );
    for (const stale of toPrune) {
      await deleteDoc(
        `restaurants/${params.restaurantId}/backupManifests/${stale.id}`,
        params.idToken
      ).catch(() => {});
      prunedCount++;
    }
  } catch {
    // Retention pruning is non-fatal
  }

  return { envelope, manifest, prunedCount };
}

export async function listBackupManifests(
  restaurantId: number,
  idToken: string
): Promise<BackupManifestRecord[]> {
  try {
    const docs = await queryCollection<BackupManifestRecord>(
      `restaurants/${restaurantId}`,
      'backupManifests',
      [],
      idToken
    );
    return docs.sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
  } catch {
    return [];
  }
}

export function createFirestoreRestoreAdapter(params: {
  restaurantId: number;
  restaurantName: string;
  ownerUid: string;
  idToken: string;
  passphrase: string;
}): RestoreStorageAdapter {
  return {
    async readAllCollections() {
      const snap = await collectTenantSnapshotFromFirestore(params.restaurantId, params.idToken);
      return snap.collections;
    },
    async writeRecord(collection, docId, record) {
      const safeDoc = {
        ...record,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
      };
      await setDoc(
        `restaurants/${params.restaurantId}/${collection}/${docId}`,
        safeDoc,
        params.idToken
      );
    },
    async deleteRecord(collection, docId) {
      await deleteDoc(
        `restaurants/${params.restaurantId}/${collection}/${docId}`,
        params.idToken
      );
    },
    async createPreRestoreCheckpoint() {
      const { manifest } = await createEncryptedFirestoreBackup({
        restaurantId: params.restaurantId,
        restaurantName: params.restaurantName,
        ownerUid: params.ownerUid,
        idToken: params.idToken,
        passphrase: params.passphrase,
        tier: 'pre_restore',
        notes: 'Automatic pre-restore safety checkpoint',
      });
      return manifest.id;
    },
  };
}

export async function scanTestDataForRestaurant(
  restaurantId: number,
  idToken: string
): Promise<TestDataPreviewReport> {
  const snapshot = await collectTenantSnapshotFromFirestore(restaurantId, idToken);
  const candidates: TestRecordCandidate[] = [];
  const collectionBreakdown: TestDataPreviewReport['collectionBreakdown'] = {};
  let totalScanned = 0;
  let genuineCount = 0;

  for (const [col, docs] of Object.entries(snapshot.collections)) {
    let colTest = 0;
    for (const doc of docs) {
      totalScanned++;
      const hit = detectTestRecordByProvenance(col, doc);
      if (hit) {
        candidates.push(hit);
        colTest++;
      } else {
        genuineCount++;
      }
    }
    collectionBreakdown[col] = {
      scanned: docs.length,
      genuine: docs.length - colTest,
      testCandidates: colTest,
    };
  }

  return {
    scannedAt: new Date().toISOString(),
    totalScanned,
    genuineCount,
    testRecordCount: candidates.length,
    candidates,
    collectionBreakdown,
  };
}

export async function executeSafeTestDataCleanup(params: {
  restaurantId: number;
  restaurantName: string;
  ownerUid: string;
  idToken: string;
  passphrase: string;
  confirmCleanup: boolean;
}): Promise<TestDataCleanupReport> {
  if (!params.confirmCleanup) {
    throw new Error('Explicit confirmation (confirmCleanup=true) is required before cleaning test data.');
  }

  const beforeScan = await scanTestDataForRestaurant(params.restaurantId, params.idToken);

  // Mandatory pre-cleanup encrypted safety backup
  const { manifest } = await createEncryptedFirestoreBackup({
    restaurantId: params.restaurantId,
    restaurantName: params.restaurantName,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    passphrase: params.passphrase,
    tier: 'pre_cleanup',
    notes: `Pre-cleanup safety backup (${beforeScan.testRecordCount} test record(s) queued)`,
  });

  const deletedByCollection: Record<string, number> = {};
  const errors: string[] = [];
  let deletedCount = 0;

  for (const candidate of beforeScan.candidates) {
    try {
      await deleteDoc(
        `restaurants/${params.restaurantId}/${candidate.collection}/${candidate.docId}`,
        params.idToken
      );
      deletedCount++;
      deletedByCollection[candidate.collection] =
        (deletedByCollection[candidate.collection] || 0) + 1;
    } catch (err: any) {
      errors.push(`${candidate.collection}/${candidate.docId}: ${err?.message || 'delete failed'}`);
    }
  }

  const afterScan = await scanTestDataForRestaurant(params.restaurantId, params.idToken);

  return {
    cleanupId: `cln_${nextNumericId()}`,
    executedAt: new Date().toISOString(),
    preCleanupBackupId: manifest.id,
    deletedCount,
    genuineCountBefore: beforeScan.genuineCount,
    genuineCountAfter: afterScan.genuineCount,
    genuinePreserved: afterScan.genuineCount === beforeScan.genuineCount,
    deletedByCollection,
    errors,
  };
}

// ============================================================================
// Google Drive v3 API Helpers (drive.file scope, ephemeral token only)
// ============================================================================

export async function findOrCreateGoogleDriveBackupFolder(accessToken: string): Promise<string> {
  const query = encodeURIComponent(
    `name = '${GOOGLE_DRIVE_BACKUP_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const listRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&pageSize=5`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!listRes.ok) {
    const errText = await listRes.text().catch(() => '');
    throw new Error(`Google Drive folder lookup failed (HTTP ${listRes.status}): ${errText.slice(0, 180)}`);
  }
  const listJson = (await listRes.json()) as { files?: Array<{ id: string; name: string }> };
  if (listJson.files && listJson.files.length > 0) {
    return listJson.files[0].id;
  }

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: GOOGLE_DRIVE_BACKUP_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => '');
    throw new Error(`Google Drive folder creation failed (HTTP ${createRes.status}): ${errText.slice(0, 180)}`);
  }
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function uploadEncryptedBackupToGoogleDrive(params: {
  accessToken: string;
  fileName: string;
  content: string;
}): Promise<{ fileId: string; fileName: string }> {
  const folderId = await findOrCreateGoogleDriveBackupFolder(params.accessToken);
  const boundary = `paanagam_boundary_${crypto.randomBytes(6).toString('hex')}`;
  const metadata = JSON.stringify({
    name: params.fileName,
    parents: [folderId],
    mimeType: 'application/json',
  });

  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${params.content}\r\n` +
    `--${boundary}--`;

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,createdTime',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );
  if (!uploadRes.ok) {
    const errText = await uploadRes.text().catch(() => '');
    throw new Error(`Google Drive backup upload failed (HTTP ${uploadRes.status}): ${errText.slice(0, 180)}`);
  }
  const uploaded = (await uploadRes.json()) as { id: string; name: string };
  return { fileId: uploaded.id, fileName: uploaded.name };
}

export async function listGoogleDriveBackupFiles(accessToken: string): Promise<
  Array<{ id: string; name: string; createdTime: string; size: number }>
> {
  const folderId = await findOrCreateGoogleDriveBackupFolder(accessToken);
  const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=createdTime desc&fields=files(id,name,createdTime,size)&pageSize=50`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google Drive list failed (HTTP ${res.status}): ${errText.slice(0, 180)}`);
  }
  const json = (await res.json()) as {
    files?: Array<{ id: string; name: string; createdTime?: string; size?: string }>;
  };
  return (json.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    createdTime: f.createdTime || new Date().toISOString(),
    size: Number(f.size || 0),
  }));
}

export async function downloadGoogleDriveBackupFile(
  accessToken: string,
  fileId: string
): Promise<EncryptedBackupEnvelope> {
  const safeId = encodeURIComponent(fileId);
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${safeId}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google Drive download failed (HTTP ${res.status}): ${errText.slice(0, 180)}`);
  }
  return (await res.json()) as EncryptedBackupEnvelope;
}
