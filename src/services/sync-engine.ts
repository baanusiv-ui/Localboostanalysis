import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getDoc, nextNumericId, patchDoc, queryCollection, setDoc } from '../db/firestore-rest.ts';
import type {
  RegisteredDeviceRecord,
  StandalonePlatform,
  SyncChangelogEntry,
  SyncConflictRecord,
  SyncMutationItem,
  SyncOperationType,
  SyncPullResponse,
  SyncPushMutationResult,
  SyncPushResponse,
  SyncStatusSummaryResponse,
} from '../lib/api.ts';

// ============================================================================
// Constants & Domain Guards
// ============================================================================

export const IMMUTABLE_SYNC_ENTITY_TYPES = [
  'posSalesSummaries',
  'posProductStats',
  'posPaymentSummaries',
  'posRecipesBom',
  'posPurchaseLots',
  'posStockMovements',
  'posOperatingExpenses',
  'loyaltyTransactions',
  'customerConsents',
  'approvalEvents',
  'reviewResponseApprovals',
  'customerImportAudits',
  'auditLogs',
] as const;

export const APPROVAL_GATED_SYNC_ENTITY_TYPES = [
  'reviewResponses',
  'crmCampaigns',
  'contentItems',
  'dailyCampaignRecommendations',
] as const;

export const SUPPORTED_SYNC_ENTITY_TYPES = [
  'customers',
  'communicationPreferences',
  'customerFeedbacks',
  'launchPlans',
  'launchTasks',
  'launchActivities',
  'launchBudgetItems',
  'growthGoals',
  'menuItems',
  'locations',
  'campaigns',
  'contentItems',
  'reviewResponses',
  'crmCampaigns',
  'dailyCampaignRecommendations',
  ...IMMUTABLE_SYNC_ENTITY_TYPES,
] as const;

const LOCAL_SYNC_DB_PATH = process.env.LOCALBOOST_SYNC_DB_PATH || '/tmp/localboost-standalone-sync-db.json';

interface StoredDeviceRecord extends RegisteredDeviceRecord {
  deviceTokenHash: string;
}

interface StoredIdempotencyRecord {
  idempotencyKey: string;
  restaurantId: number;
  deviceId: string;
  result: SyncPushMutationResult;
  createdAt: string;
}

interface RestaurantSyncPartition {
  restaurantId: number;
  ownerUid: string;
  currentSeq: number;
  devices: Record<string, StoredDeviceRecord>;
  entities: Record<string, Record<string, Record<string, any>>>;
  changelog: SyncChangelogEntry[];
  conflicts: SyncConflictRecord[];
  idempotency: Record<string, StoredIdempotencyRecord>;
}

interface LocalSyncDatabaseFile {
  version: number;
  restaurants: Record<string, RestaurantSyncPartition>;
}

let inMemorySyncDb: LocalSyncDatabaseFile | null = null;

function loadSyncDb(): LocalSyncDatabaseFile {
  if (inMemorySyncDb) return inMemorySyncDb;
  try {
    if (fs.existsSync(LOCAL_SYNC_DB_PATH)) {
      const raw = fs.readFileSync(LOCAL_SYNC_DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as LocalSyncDatabaseFile;
      if (parsed && typeof parsed === 'object' && parsed.restaurants) {
        inMemorySyncDb = parsed;
        return inMemorySyncDb;
      }
    }
  } catch (err) {
    console.warn('Warning: could not read local sync DB file, initializing fresh store:', err);
  }
  inMemorySyncDb = { version: 1, restaurants: {} };
  return inMemorySyncDb;
}

function saveSyncDb(): void {
  if (!inMemorySyncDb) return;
  try {
    const dir = path.dirname(LOCAL_SYNC_DB_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(LOCAL_SYNC_DB_PATH, JSON.stringify(inMemorySyncDb, null, 2), 'utf8');
  } catch (err) {
    console.warn('Warning: could not persist local sync DB file:', err);
  }
}

export function resetSyncStoreForTesting(restaurantId?: number): void {
  const db = loadSyncDb();
  if (restaurantId !== undefined) {
    delete db.restaurants[String(restaurantId)];
  } else {
    db.restaurants = {};
  }
  saveSyncDb();
}

function getPartition(restaurantId: number, ownerUid: string): RestaurantSyncPartition {
  const db = loadSyncDb();
  const key = String(restaurantId);
  if (!db.restaurants[key]) {
    db.restaurants[key] = {
      restaurantId,
      ownerUid,
      currentSeq: 0,
      devices: {},
      entities: {},
      changelog: [],
      conflicts: [],
      idempotency: {},
    };
    saveSyncDb();
  }
  return db.restaurants[key];
}

function hashDeviceToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function stripPublicDevice(device: StoredDeviceRecord): RegisteredDeviceRecord {
  const { deviceTokenHash: _unused, ...rest } = device;
  return rest;
}

async function safeFirestoreWrite(docPath: string, payload: Record<string, any>, idToken?: string): Promise<void> {
  if (!idToken || idToken === 'test-token' || idToken.startsWith('sim-')) return;
  try {
    await setDoc(docPath, payload, idToken);
  } catch {
    // Graceful pre-deploy fallback to local durable partition
  }
}

async function mirrorEntityToWorkspaceCollection(params: {
  restaurantId: number;
  ownerUid: string;
  entityType: string;
  entityId: string;
  operation: SyncOperationType;
  record: Record<string, any> | null;
  idToken?: string;
}): Promise<void> {
  const { restaurantId, ownerUid, entityType, entityId, operation, record, idToken } = params;
  if (!idToken || idToken === 'test-token' || idToken.startsWith('sim-')) return;
  if (operation === 'DELETE' || !record) return;

  const mirrorableCollections = new Set([
    'customers',
    'communicationPreferences',
    'customerFeedbacks',
    'launchPlans',
    'launchTasks',
    'launchActivities',
    'launchBudgetItems',
    'growthGoals',
    'menuItems',
    'locations',
    'campaigns',
    'contentItems',
    'reviewResponses',
    'crmCampaigns',
    'dailyCampaignRecommendations',
  ]);
  if (!mirrorableCollections.has(entityType)) return;

  try {
    const docPath = `restaurants/${restaurantId}/${entityType}/${entityId}`;
    const existing = await getDoc<Record<string, any>>(docPath, idToken).catch(() => null);
    if (existing) {
      await patchDoc(docPath, { ...record, restaurantId, ownerUid }, idToken);
    } else {
      await setDoc(
        docPath,
        {
          ...record,
          id: Number.isFinite(Number(entityId)) ? Number(entityId) : nextNumericId(),
          restaurantId,
          ownerUid,
        },
        idToken
      );
    }
  } catch {
    // Ignore Firestore rules mismatch on optional sync fields
  }
}

// ============================================================================
// 1. Device Registration, Authentication & Revocation
// ============================================================================

export async function registerStandaloneDevice(params: {
  restaurantId: number;
  organisationId: number;
  ownerUid: string;
  actorUid: string;
  actorEmail: string;
  actorRole: 'owner' | 'manager' | 'operator';
  platform: StandalonePlatform;
  deviceId?: string;
  deviceName: string;
  osVersion: string;
  appVersion: string;
  ipAddress?: string;
  idToken?: string;
}): Promise<{
  device: RegisteredDeviceRecord;
  deviceToken: string;
}> {
  const partition = getPartition(params.restaurantId, params.ownerUid);
  const now = new Date().toISOString();
  const cleanDeviceId =
    params.deviceId && String(params.deviceId).trim()
      ? String(params.deviceId).trim().slice(0, 120)
      : `${params.platform}-${crypto.randomBytes(6).toString('hex')}`;

  const rawToken = `lbd_${params.platform}_${params.restaurantId}_${crypto.randomBytes(24).toString('hex')}`;
  const tokenHash = hashDeviceToken(rawToken);
  const tokenPreview = `${rawToken.slice(0, 14)}...${rawToken.slice(-4)}`;

  const existing = partition.devices[cleanDeviceId];
  const record: StoredDeviceRecord = {
    id: existing?.id || nextNumericId(),
    deviceId: cleanDeviceId,
    restaurantId: params.restaurantId,
    organisationId: params.organisationId,
    ownerUid: params.ownerUid,
    registeredByUid: params.actorUid,
    registeredByEmail: params.actorEmail,
    role: params.actorRole,
    platform: params.platform,
    deviceName: String(params.deviceName || `${params.platform.toUpperCase()} Workstation`).trim().slice(0, 160),
    osVersion: String(params.osVersion || (params.platform === 'android' ? 'Android 14 (API 34)' : 'Windows 11 Pro 23H2')).trim().slice(0, 120),
    appVersion: String(params.appVersion || '2.4.0-standalone').trim().slice(0, 60),
    localDbEngine: params.platform === 'android' ? 'room_sqlcipher' : 'microsoft_data_sqlite_dpapi',
    status: 'active',
    deviceTokenPreview: tokenPreview,
    deviceTokenHash: tokenHash,
    lastSyncSeq: existing?.lastSyncSeq ?? 0,
    lastSyncAt: existing?.lastSyncAt ?? null,
    lastIpAddress: params.ipAddress || null,
    revokedAt: null,
    revokedByEmail: null,
    revocationReason: null,
    registeredAt: existing?.registeredAt || now,
    updatedAt: now,
  };

  partition.devices[cleanDeviceId] = record;
  saveSyncDb();

  await safeFirestoreWrite(
    `restaurants/${params.restaurantId}/registeredDevices/${record.id}`,
    stripPublicDevice(record),
    params.idToken
  );

  return {
    device: stripPublicDevice(record),
    deviceToken: rawToken,
  };
}

export function verifyStandaloneDeviceAccess(params: {
  restaurantId: number;
  ownerUid: string;
  deviceId: string;
  deviceToken?: string;
}): {
  allowed: boolean;
  status: number;
  errorCode?: string;
  message?: string;
  device?: RegisteredDeviceRecord;
} {
  const partition = getPartition(params.restaurantId, params.ownerUid);
  const cleanDeviceId = String(params.deviceId || '').trim();
  if (!cleanDeviceId) {
    return {
      allowed: false,
      status: 400,
      errorCode: 'DEVICE_ID_REQUIRED',
      message: 'Standalone sync requests require a registered deviceId.',
    };
  }

  const stored = partition.devices[cleanDeviceId];
  if (!stored) {
    return {
      allowed: false,
      status: 401,
      errorCode: 'DEVICE_NOT_REGISTERED',
      message: `Device '${cleanDeviceId}' is not registered for restaurant #${params.restaurantId}.`,
    };
  }

  if (stored.status === 'revoked') {
    return {
      allowed: false,
      status: 403,
      errorCode: 'DEVICE_REVOKED',
      message: `Device '${cleanDeviceId}' has been revoked (${stored.revocationReason || 'administrative revocation'}). Sync denied.`,
    };
  }

  if (params.deviceToken) {
    const providedHash = hashDeviceToken(params.deviceToken);
    if (providedHash !== stored.deviceTokenHash) {
      return {
        allowed: false,
        status: 401,
        errorCode: 'INVALID_DEVICE_TOKEN',
        message: 'Invalid standalone device registration token.',
      };
    }
  }

  return {
    allowed: true,
    status: 200,
    device: stripPublicDevice(stored),
  };
}

export function listRegisteredDevices(restaurantId: number, ownerUid: string): RegisteredDeviceRecord[] {
  const partition = getPartition(restaurantId, ownerUid);
  return Object.values(partition.devices)
    .map(stripPublicDevice)
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export async function revokeStandaloneDevice(params: {
  restaurantId: number;
  ownerUid: string;
  deviceId: string;
  actorEmail: string;
  reason?: string;
  idToken?: string;
}): Promise<RegisteredDeviceRecord> {
  const partition = getPartition(params.restaurantId, params.ownerUid);
  const stored = partition.devices[params.deviceId];
  if (!stored) {
    throw new Error(`Device '${params.deviceId}' not found.`);
  }
  const now = new Date().toISOString();
  stored.status = 'revoked';
  stored.revokedAt = now;
  stored.revokedByEmail = params.actorEmail;
  stored.revocationReason = String(params.reason || 'Revoked by administrator').trim().slice(0, 300);
  stored.updatedAt = now;
  saveSyncDb();

  await safeFirestoreWrite(
    `restaurants/${params.restaurantId}/registeredDevices/${stored.id}`,
    stripPublicDevice(stored),
    params.idToken
  );

  return stripPublicDevice(stored);
}

// ============================================================================
// 2. Two-Way Sync Push Engine (Idempotency, Immutable Guards, Conflict Handling)
// ============================================================================

const METADATA_KEYS = new Set([
  'id',
  'entityId',
  'restaurantId',
  'ownerUid',
  'syncVersion',
  'syncSeq',
  'updatedAt',
  'createdAt',
  'lastModifiedByDevice',
  'lastModifiedByPlatform',
]);

function applyApprovalInvalidationIfEdited(
  entityType: string,
  previousRecord: Record<string, any> | null,
  nextPayload: Record<string, any>
): Record<string, any> {
  if (!APPROVAL_GATED_SYNC_ENTITY_TYPES.includes(entityType as any)) {
    return nextPayload;
  }
  const cloned = { ...nextPayload };
  // Never allow a standalone sync mutation to directly transition to 'published' or 'sent' without backend publish execution
  if (cloned.status === 'published' || cloned.status === 'Published' || cloned.status === 'sent') {
    cloned.status = entityType === 'dailyCampaignRecommendations' ? 'Awaiting Approval' : 'awaiting_approval';
  }
  if (cloned.approvalStatus === 'published') {
    cloned.approvalStatus = 'pending_approval';
  }

  if (previousRecord) {
    const contentFieldsChanged =
      (cloned.draftText !== undefined && cloned.draftText !== previousRecord.draftText) ||
      (cloned.messageBody !== undefined && cloned.messageBody !== previousRecord.messageBody) ||
      (cloned.caption !== undefined && cloned.caption !== previousRecord.caption) ||
      (cloned.tamilCaption !== undefined && cloned.tamilCaption !== previousRecord.tamilCaption) ||
      (cloned.englishCaption !== undefined && cloned.englishCaption !== previousRecord.englishCaption);

    if (contentFieldsChanged) {
      const nextVersion = Number(previousRecord.version || 1) + 1;
      cloned.version = nextVersion;
      cloned.approvedVersion = null;
      cloned.approvedByUid = null;
      cloned.approvedByEmail = null;
      cloned.approvedAt = null;
      if (entityType === 'reviewResponses') {
        cloned.status = 'draft_ready';
      } else if (entityType === 'crmCampaigns') {
        cloned.status = 'draft';
      } else if (entityType === 'contentItems') {
        cloned.approvalStatus = 'draft';
      } else if (entityType === 'dailyCampaignRecommendations') {
        cloned.status = 'Draft';
      }
    }
  }
  return cloned;
}

export async function pushDeviceSyncMutations(params: {
  restaurantId: number;
  ownerUid: string;
  actorUid: string;
  deviceId: string;
  deviceToken?: string;
  platform: StandalonePlatform;
  mutations: SyncMutationItem[];
  idToken?: string;
}): Promise<SyncPushResponse> {
  const access = verifyStandaloneDeviceAccess({
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    deviceId: params.deviceId,
    deviceToken: params.deviceToken,
  });

  if (!access.allowed) {
    const err = new Error(access.message || 'Device access denied') as Error & {
      status?: number;
      errorCode?: string;
    };
    err.status = access.status;
    err.errorCode = access.errorCode;
    throw err;
  }

  const partition = getPartition(params.restaurantId, params.ownerUid);
  const now = new Date().toISOString();

  const results: SyncPushMutationResult[] = [];
  let appliedCount = 0;
  let mergedCount = 0;
  let conflictCount = 0;
  let rejectedCount = 0;
  let idempotentReplayCount = 0;

  for (const rawMutation of params.mutations || []) {
    const idempotencyKey = String(rawMutation.idempotencyKey || '').trim();
    const entityType = String(rawMutation.entityType || '').trim();
    const entityId = String(rawMutation.entityId ?? '').trim();
    const operation: SyncOperationType =
      rawMutation.operation === 'DELETE'
        ? 'DELETE'
        : rawMutation.operation === 'UPDATE'
        ? 'UPDATE'
        : 'CREATE';
    const baseVersion = Number(rawMutation.baseVersion || 0);
    const payload =
      rawMutation.payload && typeof rawMutation.payload === 'object' ? { ...rawMutation.payload } : {};

    if (!idempotencyKey || !entityType || !entityId) {
      rejectedCount++;
      results.push({
        idempotencyKey: idempotencyKey || 'missing-key',
        entityType: entityType || 'unknown',
        entityId: entityId || 'unknown',
        operation,
        status: 'VALIDATION_REJECTED',
        syncVersion: 0,
        syncSeq: partition.currentSeq,
        canonicalRecord: null,
        errorCode: 'INVALID_MUTATION_FIELDS',
        message: 'Each sync mutation requires idempotencyKey, entityType, and entityId.',
      });
      continue;
    }

    // 1. Idempotency Guard: Never duplicate records or transactions on retry
    const existingIdemp = partition.idempotency[idempotencyKey];
    if (existingIdemp) {
      idempotentReplayCount++;
      results.push({
        ...existingIdemp.result,
        status: 'IDEMPOTENT_REPLAY',
        message: `Idempotent replay: mutation '${idempotencyKey}' was already processed at seq #${existingIdemp.result.syncSeq}.`,
      });
      continue;
    }

    // 2. Immutable Financial, POS, Consent & Audit Ledger Protection
    const isImmutableType = (IMMUTABLE_SYNC_ENTITY_TYPES as readonly string[]).includes(entityType);
    const entityTable = partition.entities[entityType] || (partition.entities[entityType] = {});
    const existingRecord = entityTable[entityId] || null;

    if (isImmutableType && (operation === 'UPDATE' || operation === 'DELETE' || existingRecord !== null)) {
      rejectedCount++;
      const immutableResult: SyncPushMutationResult = {
        idempotencyKey,
        entityType,
        entityId,
        operation,
        status: 'IMMUTABLE_REJECTED',
        syncVersion: existingRecord ? Number(existingRecord.syncVersion || 1) : 0,
        syncSeq: partition.currentSeq,
        canonicalRecord: existingRecord,
        errorCode: 'IMMUTABLE_RECORD_VIOLATION',
        message: `Entity type '${entityType}' is an immutable financial/compliance ledger record and cannot be modified or deleted by client sync.`,
      };
      results.push(immutableResult);
      continue;
    }

    // 3. Handle CREATE or first-time entity registration
    if (!existingRecord) {
      if (operation === 'DELETE') {
        rejectedCount++;
        results.push({
          idempotencyKey,
          entityType,
          entityId,
          operation,
          status: 'VALIDATION_REJECTED',
          syncVersion: 0,
          syncSeq: partition.currentSeq,
          canonicalRecord: null,
          errorCode: 'ENTITY_NOT_FOUND',
          message: `Cannot delete non-existent ${entityType}#${entityId}.`,
        });
        continue;
      }

      const sanitizedPayload = applyApprovalInvalidationIfEdited(entityType, null, payload);
      partition.currentSeq += 1;
      const syncSeq = partition.currentSeq;
      const syncVersion = 1;

      const canonicalRecord: Record<string, any> = {
        ...sanitizedPayload,
        id: Number.isFinite(Number(entityId)) ? Number(entityId) : entityId,
        entityId,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        syncVersion,
        syncSeq,
        lastModifiedByDevice: params.deviceId,
        lastModifiedByPlatform: params.platform,
        createdAt: sanitizedPayload.createdAt || rawMutation.clientUpdatedAt || now,
        updatedAt: now,
      };

      entityTable[entityId] = canonicalRecord;

      const changelogEntry: SyncChangelogEntry = {
        id: nextNumericId(),
        seq: syncSeq,
        restaurantId: params.restaurantId,
        entityType,
        entityId,
        operation: 'CREATE',
        syncVersion,
        sourceDeviceId: params.deviceId,
        sourcePlatform: params.platform,
        actorUid: params.actorUid,
        record: canonicalRecord,
        changedAt: now,
      };
      partition.changelog.push(changelogEntry);

      const appliedResult: SyncPushMutationResult = {
        idempotencyKey,
        entityType,
        entityId,
        operation: 'CREATE',
        status: 'APPLIED',
        syncVersion,
        syncSeq,
        canonicalRecord,
        message: `Created ${entityType}#${entityId} at v${syncVersion} (seq #${syncSeq}).`,
      };

      partition.idempotency[idempotencyKey] = {
        idempotencyKey,
        restaurantId: params.restaurantId,
        deviceId: params.deviceId,
        result: appliedResult,
        createdAt: now,
      };

      appliedCount++;
      results.push(appliedResult);

      await mirrorEntityToWorkspaceCollection({
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        entityType,
        entityId,
        operation: 'CREATE',
        record: canonicalRecord,
        idToken: params.idToken,
      });
      continue;
    }

    // 4. Existing record exists on server: check baseVersion against existingRecord.syncVersion
    const serverVersion = Number(existingRecord.syncVersion || 1);

    if (operation === 'DELETE') {
      if (baseVersion < serverVersion) {
        // Server has a newer version than the client's baseVersion -> Server-Authoritative Conflict!
        const conflictRecord: SyncConflictRecord = {
          id: nextNumericId(),
          restaurantId: params.restaurantId,
          entityType,
          entityId,
          deviceId: params.deviceId,
          platform: params.platform,
          actorUid: params.actorUid,
          idempotencyKey,
          baseVersion,
          serverVersion,
          conflictingFields: ['__delete__'],
          clientPayload: { __deleted: true, ...payload },
          serverPayload: { ...existingRecord },
          resolutionStrategy: 'SERVER_AUTHORITATIVE',
          status: 'unresolved',
          resolvedByEmail: null,
          resolvedAt: null,
          resolutionNotes: null,
          createdAt: now,
        };
        partition.conflicts.unshift(conflictRecord);

        const conflictResult: SyncPushMutationResult = {
          idempotencyKey,
          entityType,
          entityId,
          operation,
          status: 'CONFLICT_SERVER_WON',
          syncVersion: serverVersion,
          syncSeq: partition.currentSeq,
          canonicalRecord: existingRecord,
          conflictId: conflictRecord.id,
          errorCode: 'VERSION_CONFLICT_SERVER_AUTHORITATIVE',
          message: `Conflict detected on ${entityType}#${entityId}: client baseVersion ${baseVersion} < serverVersion ${serverVersion}. Server record preserved and conflict #${conflictRecord.id} logged.`,
        };

        partition.idempotency[idempotencyKey] = {
          idempotencyKey,
          restaurantId: params.restaurantId,
          deviceId: params.deviceId,
          result: conflictResult,
          createdAt: now,
        };
        conflictCount++;
        results.push(conflictResult);
        continue;
      }

      // Clean delete
      partition.currentSeq += 1;
      const syncSeq = partition.currentSeq;
      const syncVersion = serverVersion + 1;
      const deletedTombstone: Record<string, any> = {
        ...existingRecord,
        __deleted: true,
        syncVersion,
        syncSeq,
        lastModifiedByDevice: params.deviceId,
        lastModifiedByPlatform: params.platform,
        updatedAt: now,
      };
      delete entityTable[entityId];

      partition.changelog.push({
        id: nextNumericId(),
        seq: syncSeq,
        restaurantId: params.restaurantId,
        entityType,
        entityId,
        operation: 'DELETE',
        syncVersion,
        sourceDeviceId: params.deviceId,
        sourcePlatform: params.platform,
        actorUid: params.actorUid,
        record: deletedTombstone,
        changedAt: now,
      });

      const deleteResult: SyncPushMutationResult = {
        idempotencyKey,
        entityType,
        entityId,
        operation: 'DELETE',
        status: 'APPLIED',
        syncVersion,
        syncSeq,
        canonicalRecord: deletedTombstone,
        message: `Deleted ${entityType}#${entityId} at v${syncVersion} (seq #${syncSeq}).`,
      };
      partition.idempotency[idempotencyKey] = {
        idempotencyKey,
        restaurantId: params.restaurantId,
        deviceId: params.deviceId,
        result: deleteResult,
        createdAt: now,
      };
      appliedCount++;
      results.push(deleteResult);
      continue;
    }

    // 5. UPDATE or concurrent CREATE on existing entityId
    if (baseVersion === serverVersion) {
      // Clean fast-forward update
      const sanitizedPayload = applyApprovalInvalidationIfEdited(entityType, existingRecord, payload);
      partition.currentSeq += 1;
      const syncSeq = partition.currentSeq;
      const syncVersion = serverVersion + 1;

      const updatedRecord: Record<string, any> = {
        ...existingRecord,
        ...sanitizedPayload,
        id: existingRecord.id,
        entityId,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        syncVersion,
        syncSeq,
        lastModifiedByDevice: params.deviceId,
        lastModifiedByPlatform: params.platform,
        updatedAt: now,
      };
      entityTable[entityId] = updatedRecord;

      partition.changelog.push({
        id: nextNumericId(),
        seq: syncSeq,
        restaurantId: params.restaurantId,
        entityType,
        entityId,
        operation: 'UPDATE',
        syncVersion,
        sourceDeviceId: params.deviceId,
        sourcePlatform: params.platform,
        actorUid: params.actorUid,
        record: updatedRecord,
        changedAt: now,
      });

      const updateResult: SyncPushMutationResult = {
        idempotencyKey,
        entityType,
        entityId,
        operation: 'UPDATE',
        status: 'APPLIED',
        syncVersion,
        syncSeq,
        canonicalRecord: updatedRecord,
        message: `Updated ${entityType}#${entityId} to v${syncVersion} (seq #${syncSeq}).`,
      };

      partition.idempotency[idempotencyKey] = {
        idempotencyKey,
        restaurantId: params.restaurantId,
        deviceId: params.deviceId,
        result: updateResult,
        createdAt: now,
      };
      appliedCount++;
      results.push(updateResult);

      await mirrorEntityToWorkspaceCollection({
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        entityType,
        entityId,
        operation: 'UPDATE',
        record: updatedRecord,
        idToken: params.idToken,
      });
      continue;
    }

    // 6. Version mismatch (baseVersion < serverVersion or baseVersion === 0 on existing record)
    // Determine whether client payload has conflicting fields with the current server record
    // Find the baseline snapshot at `baseVersion` from the changelog if available
    const baselineEntry =
      baseVersion > 0
        ? [...partition.changelog]
            .reverse()
            .find(
              (c) =>
                c.entityType === entityType &&
                c.entityId === entityId &&
                c.syncVersion === baseVersion &&
                c.record
            )
        : null;
    const baseSnapshot = baselineEntry?.record || null;

    const clientChangedFields: string[] = [];
    const conflictingFields: string[] = [];

    for (const [k, clientVal] of Object.entries(payload)) {
      if (METADATA_KEYS.has(k)) continue;
      const serverVal = existingRecord[k];
      const baseVal = baseSnapshot ? baseSnapshot[k] : undefined;

      const clientDiffersFromServer = JSON.stringify(clientVal) !== JSON.stringify(serverVal);
      if (!clientDiffersFromServer) continue;

      const clientChangedFromBase =
        baseSnapshot === null || JSON.stringify(clientVal) !== JSON.stringify(baseVal);
      if (!clientChangedFromBase) continue;

      clientChangedFields.push(k);

      const serverChangedFromBase =
        baseSnapshot === null || JSON.stringify(serverVal) !== JSON.stringify(baseVal);
      if (serverChangedFromBase) {
        conflictingFields.push(k);
      }
    }

    if (conflictingFields.length === 0 && clientChangedFields.length > 0 && baseSnapshot !== null) {
      // Disjoint field changes since baseVersion -> Safe Field-Level Merge
      const mergedChanges: Record<string, any> = {};
      for (const field of clientChangedFields) {
        mergedChanges[field] = payload[field];
      }
      const sanitizedMerged = applyApprovalInvalidationIfEdited(
        entityType,
        existingRecord,
        mergedChanges
      );

      partition.currentSeq += 1;
      const syncSeq = partition.currentSeq;
      const syncVersion = serverVersion + 1;

      const mergedRecord: Record<string, any> = {
        ...existingRecord,
        ...sanitizedMerged,
        id: existingRecord.id,
        entityId,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        syncVersion,
        syncSeq,
        lastModifiedByDevice: params.deviceId,
        lastModifiedByPlatform: params.platform,
        updatedAt: now,
      };
      entityTable[entityId] = mergedRecord;

      partition.changelog.push({
        id: nextNumericId(),
        seq: syncSeq,
        restaurantId: params.restaurantId,
        entityType,
        entityId,
        operation: 'UPDATE',
        syncVersion,
        sourceDeviceId: params.deviceId,
        sourcePlatform: params.platform,
        actorUid: params.actorUid,
        record: mergedRecord,
        changedAt: now,
      });

      const mergeResult: SyncPushMutationResult = {
        idempotencyKey,
        entityType,
        entityId,
        operation: 'UPDATE',
        status: 'FIELD_MERGED',
        syncVersion,
        syncSeq,
        canonicalRecord: mergedRecord,
        message: `Merged disjoint fields (${clientChangedFields.join(', ')}) on ${entityType}#${entityId} into v${syncVersion}.`,
      };

      partition.idempotency[idempotencyKey] = {
        idempotencyKey,
        restaurantId: params.restaurantId,
        deviceId: params.deviceId,
        result: mergeResult,
        createdAt: now,
      };
      mergedCount++;
      results.push(mergeResult);

      await mirrorEntityToWorkspaceCollection({
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        entityType,
        entityId,
        operation: 'UPDATE',
        record: mergedRecord,
        idToken: params.idToken,
      });
      continue;
    }

    // Conflicting fields detected -> Server-Authoritative preservation + Conflict Log entry
    const conflictRecord: SyncConflictRecord = {
      id: nextNumericId(),
      restaurantId: params.restaurantId,
      entityType,
      entityId,
      deviceId: params.deviceId,
      platform: params.platform,
      actorUid: params.actorUid,
      idempotencyKey,
      baseVersion,
      serverVersion,
      conflictingFields:
        conflictingFields.length > 0 ? conflictingFields : Object.keys(payload).filter((k) => !METADATA_KEYS.has(k)),
      clientPayload: payload,
      serverPayload: { ...existingRecord },
      resolutionStrategy: 'SERVER_AUTHORITATIVE',
      status: 'unresolved',
      resolvedByEmail: null,
      resolvedAt: null,
      resolutionNotes: null,
      createdAt: now,
    };
    partition.conflicts.unshift(conflictRecord);

    await safeFirestoreWrite(
      `restaurants/${params.restaurantId}/syncConflicts/${conflictRecord.id}`,
      conflictRecord,
      params.idToken
    );

    const conflictResult: SyncPushMutationResult = {
      idempotencyKey,
      entityType,
      entityId,
      operation,
      status: 'CONFLICT_SERVER_WON',
      syncVersion: serverVersion,
      syncSeq: partition.currentSeq,
      canonicalRecord: existingRecord,
      conflictId: conflictRecord.id,
      errorCode: 'VERSION_CONFLICT_SERVER_AUTHORITATIVE',
      message: `Server-authoritative conflict on ${entityType}#${entityId} (client baseVersion v${baseVersion} vs server v${serverVersion} on [${conflictRecord.conflictingFields.join(', ')}]). Server record preserved and conflict #${conflictRecord.id} logged.`,
    };

    partition.idempotency[idempotencyKey] = {
      idempotencyKey,
      restaurantId: params.restaurantId,
      deviceId: params.deviceId,
      result: conflictResult,
      createdAt: now,
    };

    conflictCount++;
    results.push(conflictResult);
  }

  // Update device sync metadata
  const dev = partition.devices[params.deviceId];
  if (dev) {
    dev.lastSyncAt = now;
    dev.updatedAt = now;
  }

  saveSyncDb();

  return {
    restaurantId: params.restaurantId,
    deviceId: params.deviceId,
    currentSeq: partition.currentSeq,
    processedCount: results.length,
    appliedCount,
    mergedCount,
    conflictCount,
    rejectedCount,
    idempotentReplayCount,
    results,
    syncedAt: now,
  };
}

// ============================================================================
// 3. Incremental Delta Pull Engine
// ============================================================================

export function pullDeviceSyncDeltas(params: {
  restaurantId: number;
  ownerUid: string;
  deviceId: string;
  deviceToken?: string;
  sinceSeq: number;
  limit?: number;
}): SyncPullResponse {
  const access = verifyStandaloneDeviceAccess({
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    deviceId: params.deviceId,
    deviceToken: params.deviceToken,
  });

  if (!access.allowed) {
    const err = new Error(access.message || 'Device access denied') as Error & {
      status?: number;
      errorCode?: string;
    };
    err.status = access.status;
    err.errorCode = access.errorCode;
    throw err;
  }

  const partition = getPartition(params.restaurantId, params.ownerUid);
  const sinceSeq = Math.max(0, Number(params.sinceSeq || 0));
  const maxItems = Math.min(500, Math.max(1, Number(params.limit || 200)));

  // Deduplicate changelog by (entityType, entityId) so only the latest change > sinceSeq per entity is sent, ordered by seq ascending
  const eligible = partition.changelog.filter((entry) => entry.seq > sinceSeq);
  const latestByEntity = new Map<string, SyncChangelogEntry>();
  for (const entry of eligible) {
    latestByEntity.set(`${entry.entityType}:${entry.entityId}`, entry);
  }
  const deduplicated = Array.from(latestByEntity.values()).sort((a, b) => a.seq - b.seq);
  const page = deduplicated.slice(0, maxItems);
  const hasMore = deduplicated.length > page.length;

  const highestDeliveredSeq =
    page.length > 0 ? page[page.length - 1].seq : Math.min(sinceSeq, partition.currentSeq);
  const now = new Date().toISOString();

  const dev = partition.devices[params.deviceId];
  if (dev) {
    dev.lastSyncSeq = Math.max(dev.lastSyncSeq, highestDeliveredSeq);
    dev.lastSyncAt = now;
    dev.updatedAt = now;
    saveSyncDb();
  }

  return {
    restaurantId: params.restaurantId,
    deviceId: params.deviceId,
    sinceSeq,
    currentSeq: partition.currentSeq,
    hasMore,
    changes: page,
    pulledAt: now,
  };
}

// ============================================================================
// 4. Conflict Resolution & Status Inspection
// ============================================================================

export async function resolveSyncConflict(params: {
  restaurantId: number;
  ownerUid: string;
  actorUid: string;
  actorEmail: string;
  conflictId: number;
  resolution: 'ACCEPT_SERVER' | 'APPLY_CLIENT_OVERRIDE';
  notes?: string;
  idToken?: string;
}): Promise<{
  conflict: SyncConflictRecord;
  updatedEntity: Record<string, any> | null;
  newSyncSeq: number;
}> {
  const partition = getPartition(params.restaurantId, params.ownerUid);
  const conflict = partition.conflicts.find((c) => c.id === Number(params.conflictId));
  if (!conflict) {
    throw new Error(`Sync conflict #${params.conflictId} not found.`);
  }

  const now = new Date().toISOString();
  const entityTable =
    partition.entities[conflict.entityType] || (partition.entities[conflict.entityType] = {});
  let updatedEntity: Record<string, any> | null = entityTable[conflict.entityId] || null;

  if (params.resolution === 'APPLY_CLIENT_OVERRIDE') {
    const currentServer = entityTable[conflict.entityId] || conflict.serverPayload || {};
    const sanitizedClient = applyApprovalInvalidationIfEdited(
      conflict.entityType,
      currentServer,
      conflict.clientPayload
    );

    partition.currentSeq += 1;
    const syncSeq = partition.currentSeq;
    const syncVersion = Number(currentServer.syncVersion || conflict.serverVersion || 1) + 1;

    updatedEntity = {
      ...currentServer,
      ...sanitizedClient,
      id: currentServer.id ?? conflict.entityId,
      entityId: conflict.entityId,
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      syncVersion,
      syncSeq,
      lastModifiedByDevice: `owner-override:${conflict.deviceId}`,
      lastModifiedByPlatform: conflict.platform,
      updatedAt: now,
    };
    entityTable[conflict.entityId] = updatedEntity;

    partition.changelog.push({
      id: nextNumericId(),
      seq: syncSeq,
      restaurantId: params.restaurantId,
      entityType: conflict.entityType,
      entityId: conflict.entityId,
      operation: 'UPDATE',
      syncVersion,
      sourceDeviceId: conflict.deviceId,
      sourcePlatform: 'server',
      actorUid: params.actorUid,
      record: updatedEntity,
      changedAt: now,
    });

    conflict.status = 'resolved_apply_client';
    conflict.resolutionStrategy = 'OWNER_OVERRIDE';

    await mirrorEntityToWorkspaceCollection({
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      entityType: conflict.entityType,
      entityId: conflict.entityId,
      operation: 'UPDATE',
      record: updatedEntity,
      idToken: params.idToken,
    });
  } else {
    conflict.status = 'resolved_keep_server';
  }

  conflict.resolvedByEmail = params.actorEmail;
  conflict.resolvedAt = now;
  conflict.resolutionNotes =
    String(params.notes || `Resolved via ${params.resolution} by ${params.actorEmail}`).slice(0, 500);

  saveSyncDb();

  return {
    conflict,
    updatedEntity,
    newSyncSeq: partition.currentSeq,
  };
}

export function getSyncStatusSummary(restaurantId: number, ownerUid: string): SyncStatusSummaryResponse {
  const partition = getPartition(restaurantId, ownerUid);
  const devices = Object.values(partition.devices)
    .map(stripPublicDevice)
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));

  let totalEntitiesTracked = 0;
  for (const table of Object.values(partition.entities)) {
    totalEntitiesTracked += Object.keys(table).length;
  }

  const unresolvedConflictsCount = partition.conflicts.filter((c) => c.status === 'unresolved').length;
  const activeDevicesCount = devices.filter((d) => d.status === 'active').length;
  const revokedDevicesCount = devices.filter((d) => d.status === 'revoked').length;

  return {
    restaurantId,
    currentSeq: partition.currentSeq,
    totalEntitiesTracked,
    totalChangelogEntries: partition.changelog.length,
    unresolvedConflictsCount,
    activeDevicesCount,
    revokedDevicesCount,
    devices,
    conflicts: partition.conflicts.slice(0, 50),
    recentChanges: [...partition.changelog].reverse().slice(0, 50),
    immutableEntityTypes: [...IMMUTABLE_SYNC_ENTITY_TYPES],
    approvalGatedEntityTypes: [...APPROVAL_GATED_SYNC_ENTITY_TYPES],
    serverTimestamp: new Date().toISOString(),
  };
}

// ============================================================================
// 5. Standalone Device Client Simulator (Offline SQLite/Disk Store + Outbox Queue)
// ============================================================================

export interface StandaloneClientQueueEntry {
  queueId: number;
  idempotencyKey: string;
  entityType: string;
  entityId: string;
  operation: SyncOperationType;
  baseVersion: number;
  payload: Record<string, any>;
  status: 'PENDING' | 'SYNCED' | 'FAILED' | 'CONFLICT_RESOLVED_BY_SERVER';
  retryCount: number;
  lastError: string | null;
  createdAt: string;
  syncedAt: string | null;
}

interface StandaloneClientDiskState {
  deviceId: string;
  deviceToken: string;
  platform: StandalonePlatform;
  restaurantId: number;
  ownerUid: string;
  lastSyncSeq: number;
  lastSyncAt: string | null;
  localTables: Record<string, Record<string, Record<string, any>>>;
  syncQueue: StandaloneClientQueueEntry[];
  conflictLog: Array<{
    conflictId: number;
    entityType: string;
    entityId: string;
    serverRecord: Record<string, any>;
    clientAttempt: Record<string, any>;
    loggedAt: string;
  }>;
}

export class StandaloneDeviceLocalStore {
  private readonly storageFilePath: string;
  private state: StandaloneClientDiskState;
  private isOnline = true;
  private simulatedServerFailure = false;

  constructor(params: {
    storageFilePath: string;
    deviceId: string;
    deviceToken: string;
    platform: StandalonePlatform;
    restaurantId: number;
    ownerUid: string;
  }) {
    this.storageFilePath = params.storageFilePath;
    if (fs.existsSync(this.storageFilePath)) {
      const raw = fs.readFileSync(this.storageFilePath, 'utf8');
      this.state = JSON.parse(raw) as StandaloneClientDiskState;
      if (params.deviceToken) {
        this.state.deviceToken = params.deviceToken;
      }
    } else {
      this.state = {
        deviceId: params.deviceId,
        deviceToken: params.deviceToken,
        platform: params.platform,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        lastSyncSeq: 0,
        lastSyncAt: null,
        localTables: {},
        syncQueue: [],
        conflictLog: [],
      };
      this.persistToDisk();
    }
  }

  public persistToDisk(): void {
    const dir = path.dirname(this.storageFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(this.storageFilePath, JSON.stringify(this.state, null, 2), 'utf8');
  }

  public reloadFromDisk(): void {
    const raw = fs.readFileSync(this.storageFilePath, 'utf8');
    this.state = JSON.parse(raw) as StandaloneClientDiskState;
  }

  public setOnline(online: boolean): void {
    this.isOnline = online;
  }

  public getOnlineStatus(): boolean {
    return this.isOnline;
  }

  public setSimulateTransientFailure(fail: boolean): void {
    this.simulatedServerFailure = fail;
  }

  public upsertLocalRecord(params: {
    entityType: string;
    entityId: string | number;
    payload: Record<string, any>;
    idempotencyKey?: string;
  }): {
    localRecord: Record<string, any>;
    queueEntry: StandaloneClientQueueEntry;
  } {
    const entityType = params.entityType;
    const entityId = String(params.entityId);
    const table = this.state.localTables[entityType] || (this.state.localTables[entityType] = {});
    const existing = table[entityId] || null;
    const baseVersion = existing ? Number(existing.syncVersion || 0) : 0;
    const operation: SyncOperationType = existing ? 'UPDATE' : 'CREATE';
    const now = new Date().toISOString();

    const localRecord: Record<string, any> = {
      ...(existing || {}),
      ...params.payload,
      id: Number.isFinite(Number(entityId)) ? Number(entityId) : entityId,
      entityId,
      restaurantId: this.state.restaurantId,
      syncVersion: baseVersion,
      localPendingSync: true,
      updatedAt: now,
    };
    table[entityId] = localRecord;

    const idempotencyKey =
      params.idempotencyKey ||
      `${this.state.deviceId}-${entityType}-${entityId}-v${baseVersion}-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 7)}`;

    const queueEntry: StandaloneClientQueueEntry = {
      queueId: nextNumericId(),
      idempotencyKey,
      entityType,
      entityId,
      operation,
      baseVersion,
      payload: { ...params.payload },
      status: 'PENDING',
      retryCount: 0,
      lastError: null,
      createdAt: now,
      syncedAt: null,
    };
    this.state.syncQueue.push(queueEntry);
    this.persistToDisk();

    return { localRecord, queueEntry };
  }

  public getLocalRecord(entityType: string, entityId: string | number): Record<string, any> | null {
    const table = this.state.localTables[entityType] || {};
    return table[String(entityId)] || null;
  }

  public listLocalRecords(entityType: string): Record<string, any>[] {
    const table = this.state.localTables[entityType] || {};
    return Object.values(table);
  }

  public getPendingQueue(): StandaloneClientQueueEntry[] {
    return this.state.syncQueue.filter((q) => q.status === 'PENDING' || q.status === 'FAILED');
  }

  public getAllQueueEntries(): StandaloneClientQueueEntry[] {
    return [...this.state.syncQueue];
  }

  public getConflictLogs() {
    return [...this.state.conflictLog];
  }

  public getLastSyncSeq(): number {
    return this.state.lastSyncSeq;
  }

  public async syncWithBackend(): Promise<{
    pushedCount: number;
    pulledCount: number;
    conflictsDetected: number;
    lastSyncSeq: number;
  }> {
    if (!this.isOnline) {
      throw new Error('DEVICE_OFFLINE: Cannot synchronise while network is disconnected. Operations remain queued locally.');
    }

    const pending = this.getPendingQueue();
    let pushedCount = 0;
    let conflictsDetected = 0;

    if (pending.length > 0) {
      if (this.simulatedServerFailure) {
        for (const item of pending) {
          item.status = 'FAILED';
          item.retryCount += 1;
          item.lastError = 'HTTP 503: Simulated transient backend outage';
        }
        this.persistToDisk();
        throw new Error('HTTP 503: Simulated transient backend outage');
      }

      const pushResponse = await pushDeviceSyncMutations({
        restaurantId: this.state.restaurantId,
        ownerUid: this.state.ownerUid,
        actorUid: this.state.ownerUid,
        deviceId: this.state.deviceId,
        deviceToken: this.state.deviceToken,
        platform: this.state.platform,
        mutations: pending.map((q) => ({
          idempotencyKey: q.idempotencyKey,
          entityType: q.entityType,
          entityId: q.entityId,
          operation: q.operation,
          baseVersion: q.baseVersion,
          clientUpdatedAt: q.createdAt,
          payload: q.payload,
        })),
      });

      const now = new Date().toISOString();
      for (const res of pushResponse.results) {
        const queueItem = this.state.syncQueue.find((q) => q.idempotencyKey === res.idempotencyKey);
        const table =
          this.state.localTables[res.entityType] || (this.state.localTables[res.entityType] = {});

        if (
          res.status === 'APPLIED' ||
          res.status === 'FIELD_MERGED' ||
          res.status === 'IDEMPOTENT_REPLAY'
        ) {
          if (queueItem) {
            queueItem.status = 'SYNCED';
            queueItem.syncedAt = now;
            queueItem.lastError = null;
          }
          if (res.canonicalRecord) {
            table[res.entityId] = {
              ...res.canonicalRecord,
              localPendingSync: false,
            };
          }
          pushedCount++;
        } else if (res.status === 'CONFLICT_SERVER_WON') {
          conflictsDetected++;
          if (queueItem) {
            queueItem.status = 'CONFLICT_RESOLVED_BY_SERVER';
            queueItem.syncedAt = now;
            queueItem.lastError = res.message;
          }
          if (res.canonicalRecord) {
            table[res.entityId] = {
              ...res.canonicalRecord,
              localPendingSync: false,
            };
            this.state.conflictLog.unshift({
              conflictId: res.conflictId || 0,
              entityType: res.entityType,
              entityId: res.entityId,
              serverRecord: res.canonicalRecord,
              clientAttempt: queueItem?.payload || {},
              loggedAt: now,
            });
          }
        } else {
          if (queueItem) {
            queueItem.status = 'FAILED';
            queueItem.retryCount += 1;
            queueItem.lastError = res.message;
          }
        }
      }
    }

    // Pull incremental changes from backend
    const pullResponse = pullDeviceSyncDeltas({
      restaurantId: this.state.restaurantId,
      ownerUid: this.state.ownerUid,
      deviceId: this.state.deviceId,
      deviceToken: this.state.deviceToken,
      sinceSeq: this.state.lastSyncSeq,
    });

    let pulledCount = 0;
    for (const delta of pullResponse.changes) {
      const table =
        this.state.localTables[delta.entityType] || (this.state.localTables[delta.entityType] = {});
      if (delta.operation === 'DELETE') {
        delete table[delta.entityId];
      } else if (delta.record) {
        table[delta.entityId] = {
          ...delta.record,
          localPendingSync: false,
        };
      }
      this.state.lastSyncSeq = Math.max(this.state.lastSyncSeq, delta.seq);
      pulledCount++;
    }

    this.state.lastSyncSeq = Math.max(this.state.lastSyncSeq, pullResponse.currentSeq);
    this.state.lastSyncAt = pullResponse.pulledAt;
    this.persistToDisk();

    return {
      pushedCount,
      pulledCount,
      conflictsDetected,
      lastSyncSeq: this.state.lastSyncSeq,
    };
  }
}
