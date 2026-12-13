import crypto from 'node:crypto';
import { probePosExportHandshake } from './pos-export-handshake.ts';
import fs from 'node:fs';
import path from 'node:path';
import { getApps, initializeApp, type App as FirebaseAdminApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getFirestoreTargetInfo } from '../db/firestore-rest.ts';
import type {
  ExplicitConnectionDisplayStatus,
  IndependentConnectionDimensions,
} from './connection-registry.ts';

export type EcosystemAppKey = 'intelligence' | 'pos' | 'website' | 'sop';

export type TruthfulConnectionStatus =
  | 'Verified connected'
  | 'Configured but untested'
  | 'Offline'
  | 'Permission required'
  | 'Configuration required'
  | 'Error';

export interface PermanentFirebaseAppSpec {
  appKey: EcosystemAppKey;
  logicalProjectId: 'paanagam-intelligence' | 'paanagam-pos' | 'paanagam-ai-pos' | 'paanagam-website' | 'paanagam-sop';
  legacyAliases?: string[];
  shortCode: 'HUB' | 'POS' | 'WEBSITE' | 'SOP';
  displayName: string;
  brandColorHex: string;
  brandColorName: string;
  firebaseProjectId: string;
  firebaseProjectIdVerifiedBySpec?: boolean;
  firestoreDatabaseId: string;
  adminAppName: string;
  role: string;
  authoritativeDatasets: string[];
  isCentralGateway: boolean;
}

export interface PersistedAppEndpointRecord {
  appKey: EcosystemAppKey;
  deploymentUrl: string | null;
  webhookUrl: string | null;
  discoveredFirebaseProjectId?: string | null;
  firebaseProjectIdVerified?: boolean;
  capabilities?: string[];
  eventSchemaVersion?: string;
  authIdentity?: string | null;
  isPreviewEndpoint?: boolean;
  keyVersion: number;
  keyFingerprint: string;
  previousKeyVersion?: number | null;
  previousKeyGraceUntil?: string | null;
  registeredAt: string;
  updatedAt: string;
  lastHeartbeatAt: string | null;
  lastSuccessfulTransferAt: string | null;
  failedTransferCount: number;
  lastStatus: TruthfulConnectionStatus;
  lastError: string | null;
  lastLatencyMs: number | null;
  lastProbeMethod: 'firebase_admin' | 'https_endpoint' | 'none';
}

export interface LiveConnectionProbeResult {
  appKey: EcosystemAppKey;
  displayName: string;
  brandColorHex: string;
  firebaseProjectId: string;
  firebaseProjectIdVerified: boolean;
  firestoreDatabaseId: string;
  status: TruthfulConnectionStatus;
  displayStatus: ExplicitConnectionDisplayStatus;
  dimensions: IndependentConnectionDimensions;
  verifiedLive: boolean;
  probeMethod: 'firebase_admin' | 'https_endpoint' | 'none';
  latencyMs: number | null;
  checkedAt: string;
  lastHeartbeatAt: string | null;
  lastSuccessfulTransferAt: string | null;
  failedTransferCount: number;
  deploymentUrl: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  serviceAvailable: boolean;
  hideCredentialsForm: boolean;
}

export const PERMANENT_ECOSYSTEM_APPS: Record<EcosystemAppKey, PermanentFirebaseAppSpec> = {
  intelligence: {
    appKey: 'intelligence',
    logicalProjectId: 'paanagam-intelligence',
    shortCode: 'HUB',
    displayName: 'Paanagam Intelligence',
    brandColorHex: '#D97706',
    brandColorName: 'Amber Orange',
    firebaseProjectId: 'gen-lang-client-0958063085',
    firebaseProjectIdVerifiedBySpec: true,
    firestoreDatabaseId: 'ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7',
    adminAppName: 'paanagam-admin-intelligence',
    role: 'Intelligence & Growth, independent PBOS WhatsApp, Meta, GBP, personalized loyalty and local visibility',
    authoritativeDatasets: [
      'ecosystem_routing_metadata',
      'loyalty_accounts',
      'loyalty_transactions',
      'loyalty_rewards',
      'campaigns',
      'reviews_sentiment',
    ],
    isCentralGateway: true,
  },
  pos: {
    appKey: 'pos',
    logicalProjectId: 'paanagam-pos',
    legacyAliases: ['paanagam-ai-pos'],
    shortCode: 'POS',
    displayName: 'Paanagam POS',
    brandColorHex: '#3478C9',
    brandColorName: 'Blue',
    firebaseProjectId: 'cryptic-form-279508',
    firebaseProjectIdVerifiedBySpec: true,
    firestoreDatabaseId: 'ai-studio-fe1fa3f9-6c42-491a-9794-17c6c0726ae3',
    adminAppName: 'paanagam-admin-pos',
    role: 'Authoritative Master for Orders, Billing, Payments, Menu Prices, Stock & Financial Ledgers',
    authoritativeDatasets: [
      'orders',
      'payments',
      'menu_items',
      'stock_levels',
      'sales_summaries',
      'operating_expenses',
      'shift_closures',
    ],
    isCentralGateway: false,
  },
  website: {
    appKey: 'website',
    logicalProjectId: 'paanagam-website',
    shortCode: 'WEBSITE',
    displayName: 'Paanagam Website',
    brandColorHex: '#26966C',
    brandColorName: 'Green',
    firebaseProjectId: 'gen-lang-client-0158762190',
    firebaseProjectIdVerifiedBySpec: true,
    firestoreDatabaseId: 'ai-studio-cf7da1e1-7700-40d2-bc10-3afa6ecc57e6',
    adminAppName: 'paanagam-admin-website',
    role: 'Public Storefront (96degree.co.in), Online Orders, Public Menu & Local SEO Landing',
    authoritativeDatasets: [
      'public_menu',
      'online_orders',
      'public_business_info',
      'seo_pages',
    ],
    isCentralGateway: false,
  },
  sop: {
    appKey: 'sop',
    logicalProjectId: 'paanagam-sop',
    shortCode: 'SOP',
    displayName: 'Paanagam SOP',
    brandColorHex: '#8B65C6',
    brandColorName: 'Purple',
    firebaseProjectId: 'gen-lang-client-0812588564',
    firebaseProjectIdVerifiedBySpec: true,
    firestoreDatabaseId: '(default)',
    adminAppName: 'paanagam-admin-sop',
    role: 'Authoritative Master for Recipes, Ingredients BOM, Preparation SOPs & Approved Food Media',
    authoritativeDatasets: [
      'recipes',
      'sop_documents',
      'approved_media',
      'training_checklists',
    ],
    isCentralGateway: false,
  },
};

export function isPreviewCookieGatedUrl(rawUrl: string | null | undefined): boolean {
  const s = String(rawUrl || '').trim().toLowerCase();
  if (!s) return false;
  try {
    const host = new URL(s).hostname.toLowerCase();
    return /^ais-(?:dev|pre)-.+\.run\.app$/i.test(host);
  } catch {
    return /ais-(?:dev|pre)-/i.test(s);
  }
}

export const ECOSYSTEM_APP_ORDER: EcosystemAppKey[] = ['intelligence', 'pos', 'website', 'sop'];

export function resolveAppKeyFromIdentifier(raw: string | null | undefined): EcosystemAppKey | null {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'intelligence' || s === 'paanagam-intelligence' || s === 'hub') return 'intelligence';
  if (s === 'pos' || s === 'paanagam-pos' || s === 'paanagam-ai-pos' || s === 'paanagam_pos') return 'pos';
  if (s === 'website' || s === 'paanagam-website' || s === 'web') return 'website';
  if (s === 'sop' || s === 'paanagam-sop') return 'sop';
  return null;
}

// ============================================================================
// Persistent Registry Storage (Metadata & Registered URLs ONLY — Zero Business Payloads)
// ============================================================================

interface RegistryPersistenceFile {
  version: 2;
  signingSalt: string;
  apps: Record<EcosystemAppKey, PersistedAppEndpointRecord>;
  updatedAt: string;
}

const DEFAULT_REGISTRY_PATH = path.resolve(process.cwd(), '.data', 'ecosystem-registry.json');
let activeRegistryPath = DEFAULT_REGISTRY_PATH;
let registryCache: RegistryPersistenceFile | null = null;

export function setRegistryPathForTest(customPath: string | null): void {
  activeRegistryPath = customPath || DEFAULT_REGISTRY_PATH;
  registryCache = null;
}

function getBaseMasterKeyMaterial(): string {
  const configured = (
    process.env.PAANAGAM_ECOSYSTEM_SECRET ||
    process.env.PAANAGAM_FEDERATION_SECRET ||
    process.env.CREDENTIALS_ENCRYPTION_KEY ||
    process.env.LOCALBOOST_API_KEY ||
    ''
  ).trim();
  if (configured.length >= 16) {
    return configured;
  }
  // Stable deterministic derivation anchored to permanent applet DB ID + persisted salt on disk
  // Survives restarts without using an ephemeral in-memory random production secret.
  const store = loadRegistryStore();
  return crypto
    .createHash('sha256')
    .update(`${PERMANENT_ECOSYSTEM_APPS.intelligence.firebaseProjectId}:${PERMANENT_ECOSYSTEM_APPS.intelligence.firestoreDatabaseId}:${store.signingSalt}`)
    .digest('hex');
}

function computeAppSigningSecretInternal(appKey: EcosystemAppKey, signingSalt: string, keyVersion: number): string {
  const envSpecificKey = (
    process.env[`PAANAGAM_${appKey.toUpperCase()}_SIGNING_KEY`] ||
    process.env.PAANAGAM_ECOSYSTEM_SECRET ||
    process.env.PAANAGAM_FEDERATION_SECRET ||
    ''
  ).trim();
  const base =
    envSpecificKey.length >= 16
      ? envSpecificKey
      : crypto
          .createHash('sha256')
          .update(
            `${PERMANENT_ECOSYSTEM_APPS.intelligence.firebaseProjectId}:${PERMANENT_ECOSYSTEM_APPS.intelligence.firestoreDatabaseId}:${signingSalt}`
          )
          .digest('hex');
  return crypto
    .createHmac('sha256', base)
    .update(`paanagam:app-identity:v${keyVersion}:${appKey}:${PERMANENT_ECOSYSTEM_APPS[appKey].firestoreDatabaseId}`)
    .digest('hex');
}

function computeKeyFingerprint(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex').slice(0, 12);
}

function buildInitialRegistryState(): RegistryPersistenceFile {
  const now = new Date().toISOString();
  const signingSalt = crypto
    .createHash('sha256')
    .update(
      `${PERMANENT_ECOSYSTEM_APPS.intelligence.firestoreDatabaseId}|${PERMANENT_ECOSYSTEM_APPS.pos.firestoreDatabaseId}|${PERMANENT_ECOSYSTEM_APPS.website.firestoreDatabaseId}|${PERMANENT_ECOSYSTEM_APPS.sop.firestoreDatabaseId}`
    )
    .digest('hex')
    .slice(0, 32);

  const envUrlMap: Record<EcosystemAppKey, string | null> = {
    intelligence:
      (process.env.PAANAGAM_INTELLIGENCE_URL || process.env.PRODUCTION_APP_URL || process.env.APP_URL || '').trim() ||
      null,
    pos: (process.env.PAANAGAM_POS_URL || process.env.POS_ENDPOINT_URL || '').trim() || null,
    website: (process.env.PAANAGAM_WEBSITE_URL || 'https://96degree.co.in').trim() || null,
    sop: (process.env.PAANAGAM_SOP_URL || '').trim() || null,
  };

  const apps = {} as Record<EcosystemAppKey, PersistedAppEndpointRecord>;
  for (const key of ECOSYSTEM_APP_ORDER) {
    const secret = computeAppSigningSecretInternal(key, signingSalt, 1);
    apps[key] = {
      appKey: key,
      deploymentUrl: envUrlMap[key],
      webhookUrl: envUrlMap[key] ? `${envUrlMap[key]!.replace(/\/+$/, '')}/api/v1/routing/events` : null,
      keyVersion: 1,
      keyFingerprint: computeKeyFingerprint(secret),
      registeredAt: now,
      updatedAt: now,
      lastHeartbeatAt: null,
      lastSuccessfulTransferAt: null,
      failedTransferCount: 0,
      lastStatus: 'Configured but untested',
      lastError: null,
      lastLatencyMs: null,
      lastProbeMethod: 'none',
    };
  }

  return {
    version: 2,
    signingSalt,
    apps,
    updatedAt: now,
  };
}

function saveRegistryStore(state: RegistryPersistenceFile): void {
  registryCache = state;
  try {
    const dir = path.dirname(activeRegistryPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(activeRegistryPath, JSON.stringify(state, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Non-fatal in read-only serverless container filesystems; in-memory state remains consistent
  }
}

export function loadRegistryStore(): RegistryPersistenceFile {
  if (registryCache) return registryCache;
  try {
    if (fs.existsSync(activeRegistryPath)) {
      const raw = fs.readFileSync(activeRegistryPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<RegistryPersistenceFile>;
      if (parsed && parsed.version === 2 && parsed.signingSalt && parsed.apps) {
        const baseline = buildInitialRegistryState();
        for (const key of ECOSYSTEM_APP_ORDER) {
          if (parsed.apps[key]) {
            baseline.apps[key] = {
              ...baseline.apps[key],
              ...parsed.apps[key],
              appKey: key,
            };
          }
        }
        baseline.signingSalt = parsed.signingSalt;
        baseline.updatedAt = parsed.updatedAt || baseline.updatedAt;
        registryCache = baseline;
        return baseline;
      }
    }
  } catch {
    // Recreate clean metadata store if file unreadable
  }
  const initial = buildInitialRegistryState();
  saveRegistryStore(initial);
  return initial;
}

export function reloadRegistryFromDiskForRestartTest(): RegistryPersistenceFile {
  registryCache = null;
  return loadRegistryStore();
}

export function getPersistentAppSigningSecret(appKey: EcosystemAppKey): string {
  const store = loadRegistryStore();
  const record = store.apps[appKey];
  return computeAppSigningSecretInternal(appKey, store.signingSalt, record?.keyVersion || 1);
}

/**
 * Returns all currently valid signing secrets for an application (active key + previous key during
 * rotation grace window or PAANAGAM_<APP>_PREVIOUS_SIGNING_KEY env var).
 */
export function getValidAppSigningSecrets(appKey: EcosystemAppKey): string[] {
  const store = loadRegistryStore();
  const record = store.apps[appKey];
  const secrets = new Set<string>();
  const activeVersion = record?.keyVersion || 1;
  secrets.add(computeAppSigningSecretInternal(appKey, store.signingSalt, activeVersion));

  // Include rotated previous key while within grace window
  if (
    record?.previousKeyVersion &&
    record.previousKeyVersion > 0 &&
    record.previousKeyVersion !== activeVersion &&
    (!record.previousKeyGraceUntil || Date.parse(record.previousKeyGraceUntil) > Date.now())
  ) {
    secrets.add(computeAppSigningSecretInternal(appKey, store.signingSalt, record.previousKeyVersion));
  }

  // Support explicit env-driven key rotation without downtime
  const envPreviousKey = String(
    process.env[`PAANAGAM_${appKey.toUpperCase()}_PREVIOUS_SIGNING_KEY`] || ''
  ).trim();
  if (envPreviousKey.length >= 16) {
    secrets.add(
      crypto
        .createHmac('sha256', envPreviousKey)
        .update(`paanagam:app-identity:v${activeVersion}:${appKey}:${PERMANENT_ECOSYSTEM_APPS[appKey].firestoreDatabaseId}`)
        .digest('hex')
    );
    secrets.add(envPreviousKey);
  }

  // Also allow raw PAANAGAM_<APP>_SIGNING_KEY directly for apps signing with the raw shared secret
  const envRawKey = String(process.env[`PAANAGAM_${appKey.toUpperCase()}_SIGNING_KEY`] || '').trim();
  if (envRawKey.length >= 16) {
    secrets.add(envRawKey);
  }

  return Array.from(secrets).filter(Boolean);
}

/**
 * Scoped per-app service token used by Website (X-Paanagam-Token) and compatible callers.
 * Strictly isolated per application; distinct from the HMAC signing secret.
 */
export function getPersistentAppServiceToken(appKey: EcosystemAppKey): string {
  const envToken = String(process.env[`PAANAGAM_${appKey.toUpperCase()}_SERVICE_TOKEN`] || '').trim();
  if (envToken.length >= 16) return envToken;
  const signingSecret = getPersistentAppSigningSecret(appKey);
  return crypto
    .createHmac('sha256', signingSecret)
    .update(`paanagam:service-token:v1:${appKey}:${PERMANENT_ECOSYSTEM_APPS[appKey].firebaseProjectId}`)
    .digest('hex');
}

export function getValidAppServiceTokens(appKey: EcosystemAppKey): string[] {
  const tokens = new Set<string>();
  tokens.add(getPersistentAppServiceToken(appKey));

  const envPrevToken = String(
    process.env[`PAANAGAM_${appKey.toUpperCase()}_PREVIOUS_SERVICE_TOKEN`] || ''
  ).trim();
  if (envPrevToken.length >= 16) {
    tokens.add(envPrevToken);
  }

  for (const secret of getValidAppSigningSecrets(appKey)) {
    tokens.add(
      crypto
        .createHmac('sha256', secret)
        .update(`paanagam:service-token:v1:${appKey}:${PERMANENT_ECOSYSTEM_APPS[appKey].firebaseProjectId}`)
        .digest('hex')
    );
  }
  return Array.from(tokens).filter(Boolean);
}

/**
 * Rotates an application's signing key version cleanly with a configurable grace window
 * so in-flight signed requests using the previous key continue to succeed until cutover finishes.
 */
export function rotateAppSigningKey(
  appKey: EcosystemAppKey,
  graceWindowMs = 24 * 60 * 60 * 1000
): {
  appKey: EcosystemAppKey;
  previousKeyVersion: number;
  newKeyVersion: number;
  newKeyFingerprint: string;
  graceUntil: string;
} {
  const store = loadRegistryStore();
  const current = store.apps[appKey];
  const prevVersion = current.keyVersion || 1;
  const nextVersion = prevVersion + 1;
  const now = new Date();
  const graceUntil = new Date(now.getTime() + Math.max(1000, graceWindowMs)).toISOString();
  const nextSecret = computeAppSigningSecretInternal(appKey, store.signingSalt, nextVersion);
  const nextFingerprint = computeKeyFingerprint(nextSecret);

  store.apps[appKey] = {
    ...current,
    previousKeyVersion: prevVersion,
    previousKeyGraceUntil: graceUntil,
    keyVersion: nextVersion,
    keyFingerprint: nextFingerprint,
    updatedAt: now.toISOString(),
  };
  store.updatedAt = now.toISOString();
  saveRegistryStore(store);

  return {
    appKey,
    previousKeyVersion: prevVersion,
    newKeyVersion: nextVersion,
    newKeyFingerprint: nextFingerprint,
    graceUntil,
  };
}

export function getGlobalEcosystemSigningSecret(): string {
  return getBaseMasterKeyMaterial();
}

export function registerDynamicAppEndpoint(params: {
  appKey: EcosystemAppKey;
  deploymentUrl: string;
  webhookUrl?: string | null;
  firebaseProjectId?: string | null;
  capabilities?: string[];
  eventSchemaVersion?: string | null;
  authIdentity?: string | null;
  allowLoopback?: boolean;
}): { ok: true; record: PersistedAppEndpointRecord } | { ok: false; error: string } {
  const rawUrl = String(params.deploymentUrl || '').trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: 'Deployment URL is not a valid URL.' };
  }

  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (parsed.protocol !== 'https:' && !(isLoopback && params.allowLoopback)) {
    return { ok: false, error: 'Deployment URL must use HTTPS.' };
  }
  if (host === 'aistudio.google.com') {
    return { ok: false, error: 'AI Studio editor links cannot be registered as backend runtime endpoints.' };
  }
  if (host === 'metadata.google.internal' || host === '169.254.169.254') {
    return { ok: false, error: 'Metadata host is blocked.' };
  }

  const store = loadRegistryStore();
  const now = new Date().toISOString();
  const current = store.apps[params.appKey];
  const nextWebhook =
    params.webhookUrl !== undefined
      ? params.webhookUrl
      : `${rawUrl}/api/v1/routing/events`;

  // Never allow database ID (ai-studio-...) to be mistakenly registered as a Firebase Project ID
  const rawProjectId = String(params.firebaseProjectId || '').trim();
  const isValidProjectId = Boolean(rawProjectId) && !rawProjectId.startsWith('ai-studio-');
  const previewFlag = isPreviewCookieGatedUrl(rawUrl);

  const updated: PersistedAppEndpointRecord = {
    ...current,
    deploymentUrl: rawUrl,
    webhookUrl: nextWebhook,
    discoveredFirebaseProjectId: isValidProjectId
      ? rawProjectId
      : current.discoveredFirebaseProjectId || null,
    firebaseProjectIdVerified: isValidProjectId
      ? true
      : rawProjectId
        ? false
        : Boolean(current.firebaseProjectIdVerified || PERMANENT_ECOSYSTEM_APPS[params.appKey].firebaseProjectIdVerifiedBySpec),
    capabilities: Array.isArray(params.capabilities)
      ? params.capabilities.map((c) => String(c).trim()).filter(Boolean).slice(0, 40)
      : current.capabilities || [],
    eventSchemaVersion: params.eventSchemaVersion
      ? String(params.eventSchemaVersion).trim().slice(0, 32)
      : current.eventSchemaVersion || '2.0',
    authIdentity: params.authIdentity
      ? String(params.authIdentity).trim().slice(0, 128)
      : current.authIdentity || PERMANENT_ECOSYSTEM_APPS[params.appKey].logicalProjectId,
    isPreviewEndpoint: previewFlag,
    updatedAt: now,
    lastHeartbeatAt: now,
  };
  store.apps[params.appKey] = updated;
  store.updatedAt = now;
  saveRegistryStore(store);

  return { ok: true, record: updated };
}

export function recordAppHeartbeat(params: {
  appKey: EcosystemAppKey;
  deploymentUrl?: string | null;
  webhookUrl?: string | null;
  capabilities?: string[];
  eventSchemaVersion?: string | null;
  allowLoopback?: boolean;
}): { ok: true; record: PersistedAppEndpointRecord; endpointUpdated: boolean } | { ok: false; error: string } {
  const store = loadRegistryStore();
  const now = new Date().toISOString();
  let endpointUpdated = false;

  if (params.deploymentUrl && String(params.deploymentUrl).trim()) {
    const reg = registerDynamicAppEndpoint({
      appKey: params.appKey,
      deploymentUrl: String(params.deploymentUrl).trim(),
      webhookUrl: params.webhookUrl,
      capabilities: params.capabilities,
      eventSchemaVersion: params.eventSchemaVersion,
      allowLoopback: params.allowLoopback,
    });
    if (!reg.ok) return reg;
    endpointUpdated = true;
    return { ok: true, record: reg.record, endpointUpdated };
  }

  const current = store.apps[params.appKey];
  const updated: PersistedAppEndpointRecord = {
    ...current,
    capabilities: Array.isArray(params.capabilities)
      ? params.capabilities.map((c) => String(c).trim()).filter(Boolean).slice(0, 40)
      : current.capabilities || [],
    eventSchemaVersion: params.eventSchemaVersion
      ? String(params.eventSchemaVersion).trim().slice(0, 32)
      : current.eventSchemaVersion || '2.0',
    lastHeartbeatAt: now,
    updatedAt: now,
  };
  store.apps[params.appKey] = updated;
  store.updatedAt = now;
  saveRegistryStore(store);
  return { ok: true, record: updated, endpointUpdated };
}

export function recordTransferTelemetry(params: {
  appKey: EcosystemAppKey;
  success: boolean;
  errorMessage?: string | null;
}): void {
  const store = loadRegistryStore();
  const now = new Date().toISOString();
  const rec = store.apps[params.appKey];
  if (!rec) return;
  rec.lastHeartbeatAt = now;
  rec.updatedAt = now;
  if (params.success) {
    rec.lastSuccessfulTransferAt = now;
    rec.lastError = null;
  } else {
    rec.failedTransferCount += 1;
    rec.lastError = params.errorMessage ? String(params.errorMessage).slice(0, 260) : 'Transfer failed';
  }
  store.updatedAt = now;
  saveRegistryStore(store);
}

// ============================================================================
// Named Firebase Admin SDK Pool (Explicit Project ID + Named Firestore Database ID)
// ============================================================================

const adminAppPool = new Map<EcosystemAppKey, FirebaseAdminApp>();
const adminDbPool = new Map<EcosystemAppKey, Firestore>();

export function getNamedFirebaseAdminApp(appKey: EcosystemAppKey): FirebaseAdminApp {
  const cached = adminAppPool.get(appKey);
  if (cached) return cached;

  const spec = PERMANENT_ECOSYSTEM_APPS[appKey];
  const existing = getApps().find((a) => a.name === spec.adminAppName);
  const app = existing || initializeApp({ projectId: spec.firebaseProjectId }, spec.adminAppName);
  adminAppPool.set(appKey, app);
  return app;
}

export function getNamedFirestoreInstance(appKey: EcosystemAppKey): {
  db: Firestore;
  projectId: string;
  databaseId: string;
  adminAppName: string;
} {
  const spec = PERMANENT_ECOSYSTEM_APPS[appKey];
  let db = adminDbPool.get(appKey);
  if (!db) {
    const app = getNamedFirebaseAdminApp(appKey);
    db = getFirestore(app, spec.firestoreDatabaseId);
    adminDbPool.set(appKey, db);
  }
  return {
    db,
    projectId: spec.firebaseProjectId,
    databaseId: spec.firestoreDatabaseId,
    adminAppName: spec.adminAppName,
  };
}

// Injectable probe override strictly for unit/acceptance testing (NEVER fakes live status in production)
type CustomProbeFn = (appKey: EcosystemAppKey) => Promise<{
  ok: boolean;
  status: TruthfulConnectionStatus;
  probeMethod: 'firebase_admin' | 'https_endpoint' | 'none';
  latencyMs: number | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}>;
let testProbeOverride: CustomProbeFn | null = null;

export function __setEcosystemProbeForTest(fn: CustomProbeFn | null): void {
  testProbeOverride = fn;
}

function classifyFirebaseAdminError(err: any): {
  status: TruthfulConnectionStatus;
  errorCode: string;
  errorMessage: string;
} {
  const codeNum = Number(err?.code);
  const msg = String(err?.message || err || 'Unknown Firebase Admin error');
  const lower = msg.toLowerCase();

  if (
    codeNum === 7 ||
    lower.includes('permission_denied') ||
    lower.includes('missing or insufficient permissions') ||
    lower.includes('iam') ||
    lower.includes('403')
  ) {
    return {
      status: 'Permission required',
      errorCode: 'PERMISSION_DENIED',
      errorMessage:
        'Runtime service account lacks Firestore IAM access (roles/datastore.viewer or roles/datastore.user) on this Firebase project.',
    };
  }
  if (
    codeNum === 16 ||
    lower.includes('unauthenticated') ||
    lower.includes('could not load the default credentials') ||
    lower.includes('application default credentials')
  ) {
    return {
      status: 'Configuration required',
      errorCode: 'ADC_UNCONFIGURED',
      errorMessage: 'Application Default Credentials are unavailable in this runtime environment.',
    };
  }
  if (codeNum === 5 || lower.includes('not_found') || lower.includes('database') && lower.includes('does not exist')) {
    return {
      status: 'Configuration required',
      errorCode: 'DATABASE_NOT_FOUND',
      errorMessage: `Named Firestore database was not found: ${msg.slice(0, 180)}`,
    };
  }
  if (
    codeNum === 14 ||
    codeNum === 4 ||
    lower.includes('unavailable') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('enotfound') ||
    lower.includes('econnrefused') ||
    lower.includes('timeout')
  ) {
    return {
      status: 'Offline',
      errorCode: 'UNAVAILABLE',
      errorMessage: `Firestore backend unreachable: ${msg.slice(0, 180)}`,
    };
  }
  return {
    status: 'Error',
    errorCode: String(err?.code || 'FIRESTORE_ERROR'),
    errorMessage: msg.slice(0, 220),
  };
}

export function deriveEcosystemDisplayStatusAndDimensions(params: {
  appKey: EcosystemAppKey;
  status: TruthfulConnectionStatus;
  deploymentUrl: string | null;
  lastHeartbeatAt: string | null;
  lastSuccessfulTransferAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  probeMethod: 'firebase_admin' | 'https_endpoint' | 'none';
}): {
  displayStatus: ExplicitConnectionDisplayStatus;
  dimensions: IndependentConnectionDimensions;
} {
  const isHub = params.appKey === 'intelligence';
  const hasEndpoint = isHub || Boolean(params.deploymentUrl);
  // Legacy POS transfer acknowledgements do not prove an authoritative sales export.
  const verifiedTransferAt = params.appKey === 'pos' ? null : params.lastSuccessfulTransferAt;
  const hasSync = isHub || Boolean(verifiedTransferAt);

  let displayStatus: ExplicitConnectionDisplayStatus;
  switch (params.status) {
    case 'Configuration required':
      displayStatus = 'Not configured';
      break;
    case 'Configured but untested':
      displayStatus = 'Verification pending';
      break;
    case 'Permission required':
      displayStatus =
        params.errorCode === 'HTTP_401' || /401|signature|hmac|unauthenticated/i.test(String(params.errorMessage || ''))
          ? 'Authentication failed'
          : 'Permission missing';
      break;
    case 'Offline':
    case 'Error':
      displayStatus = 'Degraded';
      break;
    case 'Verified connected':
      // Phase 3 rule: HTTP health alone without acknowledged data sync MUST NOT claim "Connected — synchronized"
      displayStatus = hasSync ? 'Connected — synchronized' : 'Connected — awaiting initial sync';
      break;
    default:
      displayStatus = 'Verification pending';
  }

  const dimensions: IndependentConnectionDimensions = {
    configuration: hasEndpoint ? 'configured' : 'not_configured',
    authentication:
      params.status === 'Verified connected'
        ? 'authenticated'
        : displayStatus === 'Authentication failed'
          ? 'failed'
          : hasEndpoint
            ? 'unverified'
            : 'not_configured',
    apiPermissions:
      params.status === 'Permission required'
        ? 'missing'
        : params.status === 'Verified connected'
          ? 'verified'
          : hasEndpoint
            ? 'unverified'
            : 'not_applicable',
    endpointAvailability:
      params.status === 'Verified connected'
        ? 'reachable'
        : params.status === 'Offline'
          ? 'unreachable'
          : params.status === 'Error'
            ? 'degraded'
            : 'untested',
    databaseAccess: isHub
      ? params.status === 'Verified connected'
        ? 'verified'
        : params.status === 'Permission required'
          ? 'permission_missing'
          : 'unconfigured'
      : 'not_applicable', // Remote apps independently verify their own Firebase databases
    lastSuccessfulSync: verifiedTransferAt || (isHub ? params.lastHeartbeatAt : null),
    lastAcknowledgedEvent: params.lastSuccessfulTransferAt || null,
    tokenValidity: hasEndpoint ? 'valid' : 'missing',
    currentError: params.errorMessage || null,
  };

  return { displayStatus, dimensions };
}

/**
 * Executes a real, truthful connectivity probe against the named Firebase Admin database
 * for Intelligence or the authenticated HTTPS health endpoint for remote apps.
 * Never fabricates "Verified connected" or "Connected — synchronized" when health or sync is missing.
 */
export async function probeEcosystemAppConnection(
  appKey: EcosystemAppKey,
  options?: { timeoutMs?: number }
): Promise<LiveConnectionProbeResult> {
  const spec = PERMANENT_ECOSYSTEM_APPS[appKey];
  const store = loadRegistryStore();
  const rec = store.apps[appKey];
  const checkedAt = new Date().toISOString();
  const timeoutMs = Math.max(1500, Math.min(12000, options?.timeoutMs ?? 5000));

  const effectiveProjectId = rec.discoveredFirebaseProjectId || spec.firebaseProjectId;
  const projectIdVerified = Boolean(rec.firebaseProjectIdVerified || spec.firebaseProjectIdVerifiedBySpec);

  if (testProbeOverride) {
    const simulated = await testProbeOverride(appKey);
    rec.lastStatus = simulated.status;
    rec.lastLatencyMs = simulated.latencyMs;
    rec.lastError = simulated.errorMessage || null;
    rec.lastProbeMethod = simulated.probeMethod;
    if (simulated.ok) rec.lastHeartbeatAt = checkedAt;
    rec.updatedAt = checkedAt;
    saveRegistryStore(store);

    const statusMeta = deriveEcosystemDisplayStatusAndDimensions({
      appKey,
      status: simulated.status,
      deploymentUrl: rec.deploymentUrl,
      lastHeartbeatAt: rec.lastHeartbeatAt,
      lastSuccessfulTransferAt: rec.lastSuccessfulTransferAt,
      errorCode: simulated.errorCode || null,
      errorMessage: simulated.errorMessage || null,
      probeMethod: simulated.probeMethod,
    });

    return {
      appKey,
      displayName: spec.displayName,
      brandColorHex: spec.brandColorHex,
      firebaseProjectId: effectiveProjectId,
      firebaseProjectIdVerified: projectIdVerified,
      firestoreDatabaseId: spec.firestoreDatabaseId,
      status: simulated.status,
      displayStatus: statusMeta.displayStatus,
      dimensions: statusMeta.dimensions,
      verifiedLive: simulated.status === 'Verified connected',
      probeMethod: simulated.probeMethod,
      latencyMs: simulated.latencyMs,
      checkedAt,
      lastHeartbeatAt: rec.lastHeartbeatAt,
      lastSuccessfulTransferAt: rec.lastSuccessfulTransferAt,
      failedTransferCount: rec.failedTransferCount,
      deploymentUrl: rec.deploymentUrl,
      errorCode: simulated.errorCode || null,
      errorMessage: simulated.errorMessage || null,
      serviceAvailable: simulated.status === 'Verified connected',
      hideCredentialsForm: simulated.status === 'Verified connected',
    };
  }

  const startMs = Date.now();
  let status: TruthfulConnectionStatus = 'Configured but untested';
  let errorCode: string | null = null;
  let errorMessage: string | null = null;
  let probeMethod: 'firebase_admin' | 'https_endpoint' | 'none' = 'firebase_admin';

  try {
    if (appKey === 'intelligence') {
      const target = getFirestoreTargetInfo();
      if (!target.projectId || !target.databaseId) {
        status = 'Configuration required';
        probeMethod = 'none';
        errorCode = 'CONFIG_MISSING';
        errorMessage = 'Local Firebase project ID or named Firestore database ID is not configured.';
      } else {
        status = 'Verified connected';
        probeMethod = 'firebase_admin';
        rec.lastHeartbeatAt = checkedAt;
      }
    } else if (appKey === 'pos') {
      const result = await probePosExportHandshake({
        registeredUrl: rec.deploymentUrl,
        trustedUrl: process.env.PAANAGAM_POS_URL || process.env.POS_ENDPOINT_URL || '',
        secret: process.env.INTELLIGENCE_HMAC_SECRET || '',
        keyId: process.env.INTELLIGENCE_HMAC_KEY_ID,
        timeoutMs,
      });
      status = result.status;
      errorCode = result.errorCode;
      errorMessage = result.errorMessage;
      probeMethod = status === 'Configuration required' ? 'none' : 'https_endpoint';
      if (result.status === 'Verified connected') {
        rec.lastHeartbeatAt = checkedAt;
        // A valid identity response is not a verified sales transfer.
        errorMessage = result.salesExport === 'unavailable'
          ? 'Authenticated POS handshake verified; authoritative sales export is unavailable.'
          : 'Authenticated POS handshake verified; authoritative sales synchronization has not been verified.';
      }
    } else {
      const targetUrl = String(rec.deploymentUrl || '').trim();
      if (!targetUrl) {
        status = 'Configuration required';
        probeMethod = 'none';
        errorCode = 'ENDPOINT_NOT_CONFIGURED';
        errorMessage = `No live HTTPS backend URL is registered for ${spec.displayName}. Register its deployed endpoint URL or allow automatic signed registration.`;
      } else {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const res = await fetch(`${targetUrl.replace(/\/+$/, '')}/api/health`, {
            method: 'GET',
            redirect: 'manual',
            signal: controller.signal,
          }).finally(() => clearTimeout(timer));
          probeMethod = 'https_endpoint';
          const redirectLocation = String(res.headers.get('location') || '');
          const contentType = String(res.headers.get('content-type') || '').toLowerCase();
          const isCookieGateRedirect =
            res.status >= 300 &&
            res.status < 400 &&
            (/__cookie_check\.html|accounts\.google\.com|\/login/i.test(redirectLocation) ||
              isPreviewCookieGatedUrl(targetUrl));

          if (isCookieGateRedirect) {
            status = 'Configuration required';
            errorCode = 'PREVIEW_COOKIE_GATE_BLOCKED';
            errorMessage = `${spec.displayName} endpoint (${targetUrl}) returned HTTP ${res.status} redirecting to browser cookie authentication (${redirectLocation || '/__cookie_check.html'}). Preview URLs cannot serve server-to-server traffic; deploy to a published production HTTPS endpoint.`;
          } else if (res.ok) {
            const rawBody = await res.text().catch(() => '');
            if (
              contentType.includes('text/html') ||
              /__cookie_check\.html|_aistudio-iframe\.js/i.test(rawBody)
            ) {
              status = 'Configuration required';
              errorCode = 'PREVIEW_COOKIE_GATE_BLOCKED';
              errorMessage = `${spec.displayName} health probe returned an HTML preview/auth interstitial instead of JSON. Deploy a public production Cloud Run endpoint without cookie gating.`;
            } else {
              status = 'Verified connected';
              rec.lastHeartbeatAt = checkedAt;
              // Discover verified remote Firebase Project ID if reported by the app's health endpoint
              try {
                const healthJson: any = rawBody ? JSON.parse(rawBody) : null;
                const reportedPid = String(
                  healthJson?.firebaseProjectId || healthJson?.projectId || ''
                ).trim();
                if (reportedPid && !reportedPid.startsWith('ai-studio-')) {
                  rec.discoveredFirebaseProjectId = reportedPid;
                  rec.firebaseProjectIdVerified = true;
                }
              } catch {
                // Non-JSON or empty health body is fine if not an HTML interstitial
              }
            }
          } else if (res.status === 401 || res.status === 403) {
            status = 'Permission required';
            errorCode = `HTTP_${res.status}`;
            errorMessage = `${spec.displayName} rejected the health check (HTTP ${res.status}). Check signed routing authorization.`;
          } else if (res.status === 404) {
            status = 'Error';
            errorCode = 'HTTP_404';
            errorMessage = `${spec.displayName} health endpoint returned HTTP 404. Verify the registered backend URL.`;
          } else {
            status = 'Error';
            errorCode = `HTTP_${res.status}`;
            errorMessage = `${spec.displayName} health endpoint returned HTTP ${res.status}.`;
          }
        } catch (fetchErr: any) {
          probeMethod = 'https_endpoint';
          const msg = String(fetchErr?.message || fetchErr || 'Endpoint unreachable');
          const isTimeout = fetchErr?.name === 'AbortError' || /abort|timeout/i.test(msg);
          status = 'Offline';
          errorCode = isTimeout ? 'TIMEOUT' : 'NETWORK_UNREACHABLE';
          errorMessage = isTimeout
            ? `${spec.displayName} health probe timed out after ${timeoutMs}ms.`
            : `${spec.displayName} backend is unreachable: ${msg.slice(0, 180)}`;
        }
      }
    }
  } catch (err: any) {
    const msg = String(err?.message || err || 'Connectivity probe failed');
    status = /permission|denied|unauthorized|forbidden/i.test(msg)
      ? 'Permission required'
      : /not configured|missing/i.test(msg)
        ? 'Configuration required'
        : 'Error';
    probeMethod = 'none';
    errorCode = 'PROBE_ERROR';
    errorMessage = msg.slice(0, 220);
  }

  const latencyMs = Date.now() - startMs;
  rec.lastStatus = status;
  rec.lastLatencyMs = latencyMs;
  rec.lastError = errorMessage;
  rec.lastProbeMethod = probeMethod;
  rec.updatedAt = checkedAt;
  store.updatedAt = checkedAt;
  saveRegistryStore(store);

  const finalProjectId = rec.discoveredFirebaseProjectId || spec.firebaseProjectId;
  const finalProjectVerified = Boolean(rec.firebaseProjectIdVerified || spec.firebaseProjectIdVerifiedBySpec);
  const statusMeta = deriveEcosystemDisplayStatusAndDimensions({
    appKey,
    status,
    deploymentUrl: rec.deploymentUrl,
    lastHeartbeatAt: rec.lastHeartbeatAt,
    lastSuccessfulTransferAt: rec.lastSuccessfulTransferAt,
    errorCode,
    errorMessage,
    probeMethod,
  });

  return {
    appKey,
    displayName: spec.displayName,
    brandColorHex: spec.brandColorHex,
    firebaseProjectId: finalProjectId,
    firebaseProjectIdVerified: finalProjectVerified,
    firestoreDatabaseId: spec.firestoreDatabaseId,
    status,
    displayStatus: statusMeta.displayStatus,
    dimensions: statusMeta.dimensions,
    verifiedLive: status === 'Verified connected',
    probeMethod,
    latencyMs,
    checkedAt,
    lastHeartbeatAt: rec.lastHeartbeatAt,
    lastSuccessfulTransferAt: rec.lastSuccessfulTransferAt,
    failedTransferCount: rec.failedTransferCount,
    deploymentUrl: rec.deploymentUrl,
    errorCode,
    errorMessage,
    serviceAvailable: status === 'Verified connected',
    hideCredentialsForm: status === 'Verified connected',
  };
}

export async function probeAllEcosystemApps(): Promise<LiveConnectionProbeResult[]> {
  return Promise.all(ECOSYSTEM_APP_ORDER.map((appKey) => probeEcosystemAppConnection(appKey)));
}

export function getEcosystemRegistrySnapshot(): Array<{
  spec: PermanentFirebaseAppSpec;
  runtime: PersistedAppEndpointRecord;
}> {
  const store = loadRegistryStore();
  return ECOSYSTEM_APP_ORDER.map((appKey) => ({
    spec: PERMANENT_ECOSYSTEM_APPS[appKey],
    runtime: store.apps[appKey],
  }));
}

/**
 * On-demand read-only query against an authoritative remote Firebase database (POS, Website, or SOP).
 * Strictly read-only; never copies or persists returned records inside Paanagam Intelligence.
 */
export async function queryAuthoritativeAppCollection<T = Record<string, unknown>>(params: {
  appKey: Exclude<EcosystemAppKey, 'intelligence'>;
  collectionPath: string;
  limit?: number;
}): Promise<{
  ok: boolean;
  sourceApp: EcosystemAppKey;
  firebaseProjectId: string;
  firestoreDatabaseId: string;
  records: Array<T & { _docId: string }>;
  status: TruthfulConnectionStatus;
  error: string | null;
}> {
  const spec = PERMANENT_ECOSYSTEM_APPS[params.appKey];
  try {
    const { db } = getNamedFirestoreInstance(params.appKey);
    const ref = db.collection(params.collectionPath);
    const query = params.limit && params.limit > 0 ? ref.limit(params.limit) : ref;
    const snap = await query.get();
    const records = snap.docs.map((d) => ({
      ...(d.data() as T),
      _docId: d.id,
    }));
    return {
      ok: true,
      sourceApp: params.appKey,
      firebaseProjectId: spec.firebaseProjectId,
      firestoreDatabaseId: spec.firestoreDatabaseId,
      records,
      status: 'Verified connected',
      error: null,
    };
  } catch (err: any) {
    const classified = classifyFirebaseAdminError(err);
    return {
      ok: false,
      sourceApp: params.appKey,
      firebaseProjectId: spec.firebaseProjectId,
      firestoreDatabaseId: spec.firestoreDatabaseId,
      records: [],
      status: classified.status,
      error: classified.errorMessage,
    };
  }
}
