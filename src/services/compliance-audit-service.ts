import crypto from 'node:crypto';
import { queryCollection } from '../db/firestore-rest.ts';
import {
  auditLoggingService,
  sanitizeAuditMetadata,
  type AuditOutcome,
} from './audit-logging-service.ts';

export type ComplianceAuditDomain =
  | 'regulatory_licence'
  | 'expiry_date'
  | 'facility_inspection';

export interface ComplianceFieldChange {
  field: string;
  previousValue: string | number | boolean | null;
  newValue: string | number | boolean | null;
}

export interface ComplianceAuditEntry {
  id: string;
  timestamp: string;
  organisationId: number;
  restaurantId: number;
  outletId: string;
  actorUid: string;
  actorEmail: string | null;
  actorRole: string | null;
  domain: ComplianceAuditDomain;
  action: string;
  entityType: string;
  entityId: string;
  targetLabel: string;
  summary: string;
  outcome: AuditOutcome;
  expiryChanged: boolean;
  previousExpiryDate: string | null;
  newExpiryDate: string | null;
  expiryDeltaDays: number | null;
  changes: ComplianceFieldChange[];
}

export interface RecordComplianceAuditInput {
  organisationId: number;
  restaurantId: number;
  ownerUid: string;
  actorUid: string;
  actorEmail?: string | null;
  actorRole?: string | null;
  outletId?: string;
  domain: ComplianceAuditDomain;
  action: string;
  entityType: string;
  entityId: string;
  targetLabel: string;
  summary: string;
  outcome?: AuditOutcome;
  previousExpiryDate?: string | null;
  newExpiryDate?: string | null;
  changes?: ComplianceFieldChange[];
  extraMetadata?: Record<string, unknown>;
  idToken?: string;
}

export interface ComplianceAuditQueryParams {
  organisationId: number;
  restaurantId: number;
  ownerUid: string;
  outletId?: string;
  idToken?: string;
  domain?: ComplianceAuditDomain | 'all';
  action?: string;
  fromDate?: string; // YYYY-MM-DD
  toDate?: string; // YYYY-MM-DD
  search?: string;
  limit?: number;
}

export const COMPLIANCE_AUDIT_ENTITY_TYPES = new Set([
  'regulatory_licence',
  'compliance_expiry',
  'facility_inspection',
  'equipment_maintenance',
  'housekeeping_inspection',
  'daily_inspection_checklist',
  'cctv_zone_compliance',
  'energy_safety_asset',
]);

/**
 * Computes day difference between two YYYY-MM-DD dates (positive = extended, negative = shortened).
 */
export function computeExpiryDeltaDays(
  previousExpiryDate: string | null | undefined,
  newExpiryDate: string | null | undefined
): number | null {
  if (!previousExpiryDate || !newExpiryDate) return null;
  const prevMs = Date.parse(`${String(previousExpiryDate).slice(0, 10)}T00:00:00Z`);
  const nextMs = Date.parse(`${String(newExpiryDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(prevMs) || Number.isNaN(nextMs)) return null;
  return Math.round((nextMs - prevMs) / (1000 * 60 * 60 * 24));
}

/**
 * Computes deterministic field-level diffs between two records for tracked keys.
 */
export function computeFieldChanges(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
  trackedFields: readonly string[]
): ComplianceFieldChange[] {
  const changes: ComplianceFieldChange[] = [];
  for (const field of trackedFields) {
    const prevRaw = before ? before[field] : null;
    const nextRaw = after ? after[field] : null;
    const prevVal = normalizeScalar(prevRaw);
    const nextVal = normalizeScalar(nextRaw);
    if (prevVal !== nextVal) {
      changes.push({
        field,
        previousValue: prevVal,
        newValue: nextVal,
      });
    }
  }
  return changes;
}

function normalizeScalar(value: unknown): string | number | boolean | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'string') return value.trim().slice(0, 240);
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  return String(value).slice(0, 240);
}

/**
 * Appends an immutable compliance audit entry to the tenant's audit log store
 * (Firestore `organisations/{orgId}/auditLogs/{id}` + PostgreSQL when available).
 */
export async function recordComplianceAuditEvent(
  input: RecordComplianceAuditInput
): Promise<ComplianceAuditEntry> {
  const previousExpiryDate = input.previousExpiryDate ? String(input.previousExpiryDate).slice(0, 10) : null;
  const newExpiryDate = input.newExpiryDate ? String(input.newExpiryDate).slice(0, 10) : null;
  const expiryChanged = Boolean(
    (previousExpiryDate && newExpiryDate && previousExpiryDate !== newExpiryDate) ||
      (!previousExpiryDate && newExpiryDate && input.domain === 'expiry_date') ||
      (previousExpiryDate && !newExpiryDate)
  );
  const expiryDeltaDays = computeExpiryDeltaDays(previousExpiryDate, newExpiryDate);
  const safeChanges = (input.changes || []).slice(0, 20).map((c) => ({
    field: String(c.field).slice(0, 64),
    previousValue: normalizeScalar(c.previousValue),
    newValue: normalizeScalar(c.newValue),
  }));

  const metadata = sanitizeAuditMetadata({
    auditScope: 'compliance_facilities',
    complianceDomain: input.domain,
    outletId: input.outletId || 'valayapatty-main',
    restaurantId: input.restaurantId,
    actorRole: input.actorRole || null,
    summary: input.summary.slice(0, 360),
    expiryChanged,
    previousExpiryDate,
    newExpiryDate,
    expiryDeltaDays,
    changes: safeChanges,
    ...(input.extraMetadata || {}),
  });

  const persisted = await auditLoggingService.logPlatformAuditEvent({
    organisationId: input.organisationId,
    restaurantId: input.restaurantId,
    ownerUid: input.ownerUid,
    actorUid: input.actorUid,
    actorType: 'user',
    actorEmail: input.actorEmail || null,
    category: 'governance',
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    targetLabel: input.targetLabel,
    outcome: input.outcome || 'success',
    metadata,
    idToken: input.idToken,
  });

  return {
    id: String(persisted.id),
    timestamp: persisted.createdAt,
    organisationId: input.organisationId,
    restaurantId: input.restaurantId,
    outletId: input.outletId || 'valayapatty-main',
    actorUid: persisted.actorUid,
    actorEmail: persisted.actorEmail,
    actorRole: input.actorRole || null,
    domain: input.domain,
    action: persisted.action,
    entityType: persisted.entityType,
    entityId: persisted.entityId,
    targetLabel: input.targetLabel,
    summary: input.summary,
    outcome: persisted.outcome,
    expiryChanged,
    previousExpiryDate,
    newExpiryDate,
    expiryDeltaDays,
    changes: safeChanges,
  };
}

export function hasExactComplianceAuditScope(row: Record<string, any>, restaurantId: number, outletId: string): boolean {
  const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  const restaurants = [row.restaurantId, meta.restaurantId].filter(value => value !== null && value !== undefined);
  return restaurants.length > 0 && restaurants.every(value => value === restaurantId) && meta.outletId === outletId &&
    (row.outletId === undefined || row.outletId === outletId);
}

function mapRawAuditRowToComplianceEntry(
  row: Record<string, any>,
  organisationId: number,
  restaurantId: number
): ComplianceAuditEntry | null {
  const meta = (row.metadata && typeof row.metadata === 'object' ? row.metadata : {}) as Record<
    string,
    any
  >;
  const entityType = String(row.entityType || '');
  const action = String(row.action || '');
  const isComplianceScoped =
    meta.auditScope === 'compliance_facilities' ||
    COMPLIANCE_AUDIT_ENTITY_TYPES.has(entityType) ||
    action.startsWith('compliance.') ||
    action.startsWith('facility.inspection.');

  if (!isComplianceScoped) return null;

  const rowRestaurantId =
    row.restaurantId !== null && row.restaurantId !== undefined
      ? Number(row.restaurantId)
      : meta.restaurantId !== null && meta.restaurantId !== undefined
        ? Number(meta.restaurantId)
        : null;

  if (rowRestaurantId !== null && Number.isFinite(rowRestaurantId) && rowRestaurantId !== restaurantId) {
    return null;
  }

  const rawDomain = String(meta.complianceDomain || '');
  const domain: ComplianceAuditDomain =
    rawDomain === 'expiry_date' || rawDomain === 'facility_inspection' || rawDomain === 'regulatory_licence'
      ? rawDomain
      : action.includes('expiry')
        ? 'expiry_date'
        : entityType.includes('inspection') || action.startsWith('facility.inspection')
          ? 'facility_inspection'
          : 'regulatory_licence';

  const previousExpiryDate =
    typeof meta.previousExpiryDate === 'string' && meta.previousExpiryDate
      ? meta.previousExpiryDate.slice(0, 10)
      : null;
  const newExpiryDate =
    typeof meta.newExpiryDate === 'string' && meta.newExpiryDate
      ? meta.newExpiryDate.slice(0, 10)
      : null;
  const expiryChanged =
    Boolean(meta.expiryChanged) ||
    Boolean(previousExpiryDate && newExpiryDate && previousExpiryDate !== newExpiryDate);
  const expiryDeltaDays =
    typeof meta.expiryDeltaDays === 'number'
      ? meta.expiryDeltaDays
      : computeExpiryDeltaDays(previousExpiryDate, newExpiryDate);

  const rawChanges = Array.isArray(meta.changes) ? meta.changes : [];
  const changes: ComplianceFieldChange[] = rawChanges
    .filter((c: any) => c && typeof c === 'object' && typeof c.field === 'string')
    .map((c: any) => ({
      field: String(c.field),
      previousValue: normalizeScalar(c.previousValue),
      newValue: normalizeScalar(c.newValue),
    }));

  return {
    id: String(row.id ?? ''),
    timestamp: String(row.timestamp || row.createdAt || ''),
    organisationId: Number(row.organisationId || organisationId),
    restaurantId: rowRestaurantId ?? restaurantId,
    outletId: typeof meta.outletId === 'string' ? meta.outletId : 'valayapatty-main',
    actorUid: String(row.actorUid || row.ownerUid || ''),
    actorEmail:
      typeof row.actorEmail === 'string'
        ? row.actorEmail
        : typeof meta.actorEmail === 'string'
          ? meta.actorEmail
          : null,
    actorRole: typeof meta.actorRole === 'string' ? meta.actorRole : null,
    domain,
    action,
    entityType,
    entityId: String(row.entityId || ''),
    targetLabel:
      typeof row.targetLabel === 'string' && row.targetLabel
        ? row.targetLabel
        : typeof meta.targetLabel === 'string' && meta.targetLabel
          ? meta.targetLabel
          : String(row.entityId || 'Compliance Record'),
    summary:
      typeof meta.summary === 'string' && meta.summary
        ? meta.summary
        : `${action} on ${entityType} (${row.entityId || ''})`,
    outcome: (row.outcome || meta.outcome || 'success') as AuditOutcome,
    expiryChanged,
    previousExpiryDate,
    newExpiryDate,
    expiryDeltaDays,
    changes,
  };
}

/**
 * Pure filter/sort pipeline for compliance audit trail entries (used by both live query and unit tests).
 */
export function filterComplianceAuditEntries(
  entries: readonly ComplianceAuditEntry[],
  filters: {
    domain?: ComplianceAuditDomain | 'all';
    action?: string;
    fromDate?: string;
    toDate?: string;
    search?: string;
    limit?: number;
  }
): ComplianceAuditEntry[] {
  const domainFilter = filters.domain && filters.domain !== 'all' ? filters.domain : null;
  const actionFilter = filters.action ? filters.action.trim().toLowerCase() : '';
  const searchFilter = filters.search ? filters.search.trim().toLowerCase() : '';
  const fromMs =
    filters.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.fromDate)
      ? Date.parse(`${filters.fromDate}T00:00:00Z`)
      : null;
  const toMs =
    filters.toDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.toDate)
      ? Date.parse(`${filters.toDate}T23:59:59.999Z`)
      : null;
  const limit = Math.min(500, Math.max(1, Math.round(Number(filters.limit) || 100)));

  return entries
    .filter((entry) => {
      if (domainFilter === 'expiry_date') {
        // Include entries explicitly tagged as expiry_date OR any entry where an expiry date changed
        if (entry.domain !== 'expiry_date' && !entry.expiryChanged) return false;
      } else if (domainFilter && entry.domain !== domainFilter) {
        return false;
      }
      if (actionFilter && !entry.action.toLowerCase().includes(actionFilter)) {
        return false;
      }
      const tsMs = Date.parse(entry.timestamp || '');
      if (fromMs !== null && !Number.isNaN(tsMs) && tsMs < fromMs) return false;
      if (toMs !== null && !Number.isNaN(tsMs) && tsMs > toMs) return false;

      if (searchFilter) {
        const haystack = [
          entry.targetLabel,
          entry.summary,
          entry.action,
          entry.entityType,
          entry.entityId,
          entry.actorEmail || '',
          entry.actorUid,
          entry.previousExpiryDate || '',
          entry.newExpiryDate || '',
          ...entry.changes.map((c) => `${c.field} ${c.previousValue ?? ''} ${c.newValue ?? ''}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(searchFilter)) return false;
      }
      return true;
    })
    .sort((a, b) => Date.parse(b.timestamp || '0') - Date.parse(a.timestamp || '0'))
    .slice(0, limit);
}

/**
 * Queries tenant-isolated compliance audit logs from immutable Firestore `organisations/{orgId}/auditLogs`
 * (and PostgreSQL via auditLoggingService when available), merging and deduplicating by ID.
 */
export async function listComplianceAuditTrail(params: ComplianceAuditQueryParams): Promise<{
  entries: ComplianceAuditEntry[];
  summary: {
    totalEvents: number;
    regulatoryLicenceChanges: number;
    expiryDateChanges: number;
    facilityInspectionEvents: number;
  };
}> {
  const byId = new Map<string, ComplianceAuditEntry>();

  // 1. Query Firestore append-only tenant auditLogs directly (primary source in preview/Firebase deployments)
  if (params.idToken) {
    const fsRows = await queryCollection<Record<string, any>>(
      `organisations/${params.organisationId}`,
      'auditLogs',
      [{ field: 'ownerUid', op: 'EQUAL', value: params.ownerUid }],
      params.idToken
    ).catch(() => []);

    for (const row of fsRows) {
      if (row.ownerUid !== params.ownerUid) continue;
      if (Number(row.organisationId) !== params.organisationId) continue;
      if (params.outletId && !hasExactComplianceAuditScope(row, params.restaurantId, params.outletId)) continue;
      const mapped = mapRawAuditRowToComplianceEntry(row, params.organisationId, params.restaurantId);
      if (mapped && mapped.id) {
        byId.set(mapped.id, mapped);
      }
    }
  }

  // 2. Also query auditLoggingService (PostgreSQL when available) and merge any missing IDs
  const pgRes = await auditLoggingService
    .queryAuditLogs({
      ownerUid: params.ownerUid,
      organisationId: params.organisationId,
      restaurantId: params.restaurantId,
      category: 'governance',
      limit: 200,
      idToken: params.idToken,
    })
    .catch(() => ({ source: 'firestore_fallback' as const, logs: [] }));

  for (const row of pgRes.logs) {
    if (params.outletId && !hasExactComplianceAuditScope(row, params.restaurantId, params.outletId)) continue;
    const mapped = mapRawAuditRowToComplianceEntry(row, params.organisationId, params.restaurantId);
    if (mapped && mapped.id && !byId.has(mapped.id)) {
      byId.set(mapped.id, mapped);
    }
  }

  const allScoped = Array.from(byId.values());
  const filtered = filterComplianceAuditEntries(allScoped, {
    domain: params.domain,
    action: params.action,
    fromDate: params.fromDate,
    toDate: params.toDate,
    search: params.search,
    limit: params.limit,
  });

  const summary = {
    totalEvents: filtered.length,
    regulatoryLicenceChanges: filtered.filter((e) => e.domain === 'regulatory_licence').length,
    expiryDateChanges: filtered.filter((e) => e.domain === 'expiry_date' || e.expiryChanged).length,
    facilityInspectionEvents: filtered.filter((e) => e.domain === 'facility_inspection').length,
  };

  return { entries: filtered, summary };
}

/**
 * RFC 4180 CSV cell escaping with strict CSV formula-injection neutralization
 * (prefixes cells starting with =, +, -, @, tab, or CR with a single quote).
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const cleaned = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const trimmedStart = cleaned.replace(/^ +/, '');
  const neutralized = /^[=+\-@\t\r]/.test(trimmedStart) ? `'${cleaned}` : cleaned;
  if (/[",\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function formatChangesForCsv(changes: readonly ComplianceFieldChange[]): string {
  if (!changes.length) return '';
  return changes
    .map(
      (c) =>
        `${c.field}: ${c.previousValue === null ? 'none' : String(c.previousValue)} -> ${c.newValue === null ? 'none' : String(c.newValue)}`
    )
    .join('; ');
}

export function serializeComplianceAuditToCsv(entries: readonly ComplianceAuditEntry[]): {
  content: string;
  sha256: string;
} {
  const headers = [
    'Audit ID',
    'Timestamp (UTC)',
    'Domain',
    'Action',
    'Entity Type',
    'Entity ID',
    'Target',
    'Summary',
    'Previous Expiry Date',
    'New Expiry Date',
    'Expiry Delta (Days)',
    'Field Changes',
    'Outcome',
    'Actor Email',
    'Actor Role',
    'Actor UID',
    'Outlet ID',
  ];

  const rows = entries.map((e) =>
    [
      e.id,
      e.timestamp,
      e.domain,
      e.action,
      e.entityType,
      e.entityId,
      e.targetLabel,
      e.summary,
      e.previousExpiryDate ?? '',
      e.newExpiryDate ?? '',
      e.expiryDeltaDays !== null ? String(e.expiryDeltaDays) : '',
      formatChangesForCsv(e.changes),
      e.outcome,
      e.actorEmail ?? '',
      e.actorRole ?? '',
      e.actorUid,
      e.outletId,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  // Prepend UTF-8 BOM so Excel opens Tamil/Unicode characters cleanly
  const content = `\uFEFF${headers.map(escapeCsvCell).join(',')}\n${rows.join('\n')}\n`;
  const sha256 = crypto.createHash('sha256').update(content, 'utf8').digest('hex');
  return { content, sha256 };
}

export function serializeComplianceAuditToJson(params: {
  organisationId: number;
  restaurantId: number;
  exportedBy: string;
  filters: Record<string, string | null>;
  entries: readonly ComplianceAuditEntry[];
}): {
  content: string;
  sha256: string;
} {
  const payload = {
    schemaVersion: '1.0',
    auditTrailType: 'regulatory_compliance_and_facility_inspections',
    exportedAt: new Date().toISOString(),
    exportedBy: params.exportedBy,
    organisationId: params.organisationId,
    restaurantId: params.restaurantId,
    filters: params.filters,
    totalRecords: params.entries.length,
    records: params.entries,
  };
  const content = `${JSON.stringify(payload, null, 2)}\n`;
  const sha256 = crypto.createHash('sha256').update(content, 'utf8').digest('hex');
  return { content, sha256 };
}
