import crypto from 'node:crypto';
import {
  nextNumericId,
  queryCollection,
  setDoc,
} from '../db/firestore-rest.ts';
import { recordComplianceAuditEvent } from './compliance-audit-service.ts';
import { resolvePbosPersistenceAdapter, PbosPersistenceError, type PbosPersistenceAdapter } from './pbos-firestore-store.ts';
import {
  belongsToFacilitiesScope,
  evaluateComplianceLicence,
  type ComplianceLicenceRecord,
  type EquipmentMaintenanceRecord,
  type FacilityInspectionRecord,
} from './compliance-facilities-service.ts';

export type AuditScheduleCadence = 'EVERY_12H' | 'DAILY' | 'WEEKLY';

export type DeadlineSeverity = 'EXPIRED' | 'CRITICAL' | 'WARNING_30D';

export type ComplianceDeadlineItemKind =
  | 'regulatory_licence'
  | 'facility_inspection'
  | 'equipment_maintenance';

export interface UpcomingComplianceDeadlineItem {
  id: string;
  itemKind: ComplianceDeadlineItemKind;
  title: string;
  subtitle: string;
  dueDate: string; // YYYY-MM-DD
  daysRemaining: number;
  severity: DeadlineSeverity;
  badgeLabel: string;
  targetSubTab: 'compliance_licences' | 'compliance_audit' | 'equipment_maintenance';
}

export interface ComplianceDeadlineSummary {
  leadWindowDays: number;
  totalUrgent30d: number;
  expiredCount: number;
  critical7dCount: number;
  expiringWithin30dCount: number;
  licencesExpiring30d: number;
  inspectionsDue30d: number;
  equipmentDue30d: number;
  items: UpcomingComplianceDeadlineItem[];
}

export interface ComplianceAuditRunSummary {
  runId: string;
  ranAt: string;
  trigger: 'scheduled' | 'auto_due' | 'manual';
  scannedLicences: number;
  scannedInspections: number;
  scannedEquipment: number;
  flaggedCount: number;
  notificationsDispatched: number;
  notifiedManagersCount: number;
}

export interface ComplianceAuditScheduleRecord {
  id: string;
  restaurantId: number;
  organisationId: number;
  ownerUid: string;
  outletId: string;
  recordKind: 'audit_schedule';
  enabled: boolean;
  cadence: AuditScheduleCadence;
  leadWindowDays: number;
  notifyRoles: Array<'owner' | 'administrator' | 'manager'>;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastRunSummary: ComplianceAuditRunSummary | null;
  createdAt: string;
  updatedAt: string;
}

export interface ComplianceManagerNotificationRecord {
  id: string;
  restaurantId: number;
  organisationId: number;
  ownerUid: string;
  outletId: string;
  recordKind: 'manager_alert';
  dedupeKey: string;
  runId: string;
  itemId: string;
  itemKind: ComplianceDeadlineItemKind;
  severity: DeadlineSeverity;
  title: string;
  message: string;
  dueDate: string;
  daysRemaining: number;
  recipientEmails: string[];
  recipientRoles: string[];
  acknowledged: boolean;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ManagerRecipient {
  uid: string;
  email: string;
  displayName: string;
  role: string;
}

const COL_COMPLIANCE = 'pbosFacilitiesCompliance';
const COL_EQUIPMENT = 'pbosFacilitiesEquipment';

export const CADENCE_INTERVAL_MS: Record<AuditScheduleCadence, number> = {
  EVERY_12H: 12 * 60 * 60 * 1000,
  DAILY: 24 * 60 * 60 * 1000,
  WEEKLY: 7 * 24 * 60 * 60 * 1000,
};

export function computeDaysUntilIsoDate(
  isoDate: string,
  referenceDateIso: string = new Date().toISOString()
): number | null {
  if (!/^\d{4}-\d{2}-\d{2}/.test(String(isoDate || ''))) return null;
  const refMs = Date.parse(`${referenceDateIso.slice(0, 10)}T00:00:00Z`);
  const dueMs = Date.parse(`${String(isoDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(refMs) || Number.isNaN(dueMs)) return null;
  return Math.round((dueMs - refMs) / (1000 * 60 * 60 * 24));
}

export function formatDeadlineBadge(daysRemaining: number): {
  severity: DeadlineSeverity;
  badgeLabel: string;
} {
  if (daysRemaining <= 0) {
    return {
      severity: 'EXPIRED',
      badgeLabel:
        daysRemaining === 0
          ? 'EXPIRES TODAY'
          : `EXPIRED · ${Math.abs(daysRemaining)}d overdue`,
    };
  }
  if (daysRemaining <= 7) {
    return {
      severity: 'CRITICAL',
      badgeLabel: `URGENT · ${daysRemaining}d left`,
    };
  }
  return {
    severity: 'WARNING_30D',
    badgeLabel: `EXPIRING IN ${daysRemaining}d`,
  };
}

/**
 * Deterministically evaluates licences, facility inspections, and equipment maintenance checks
 * due or expiring within the lead window (default 30 days).
 */
export function evaluateUpcomingComplianceDeadlines(params: {
  licences: readonly ComplianceLicenceRecord[];
  inspections: readonly FacilityInspectionRecord[];
  equipment: readonly EquipmentMaintenanceRecord[];
  leadWindowDays?: number;
  referenceDateIso?: string;
}): ComplianceDeadlineSummary {
  const leadWindowDays = Math.max(7, Math.min(90, Math.round(params.leadWindowDays ?? 30)));
  const refIso = params.referenceDateIso || new Date().toISOString();
  const items: UpcomingComplianceDeadlineItem[] = [];

  for (const lic of params.licences) {
    const evalRes = evaluateComplianceLicence(lic, refIso);
    if (evalRes.daysRemaining <= leadWindowDays) {
      const { severity, badgeLabel } = formatDeadlineBadge(evalRes.daysRemaining);
      items.push({
        id: lic.id,
        itemKind: 'regulatory_licence',
        title: lic.name,
        subtitle: `${lic.licenceNumber} · ${lic.authority}`,
        dueDate: lic.expiryDate,
        daysRemaining: evalRes.daysRemaining,
        severity,
        badgeLabel,
        targetSubTab: 'compliance_licences',
      });
    }
  }

  for (const insp of params.inspections) {
    if (!insp.nextDueDate) continue;
    const days = computeDaysUntilIsoDate(insp.nextDueDate, refIso);
    if (days !== null && days <= leadWindowDays) {
      const { severity, badgeLabel } = formatDeadlineBadge(days);
      items.push({
        id: insp.id,
        itemKind: 'facility_inspection',
        title: insp.title,
        subtitle: `${insp.authority} · Next Inspection Due`,
        dueDate: insp.nextDueDate,
        daysRemaining: days,
        severity,
        badgeLabel,
        targetSubTab: 'compliance_audit',
      });
    }
  }

  for (const eq of params.equipment) {
    if (eq.status === 'COMPLETED') continue;
    const days = computeDaysUntilIsoDate(eq.nextDueAt, refIso);
    if (days !== null && days <= leadWindowDays) {
      const { severity, badgeLabel } = formatDeadlineBadge(days);
      items.push({
        id: eq.id,
        itemKind: 'equipment_maintenance',
        title: `${eq.equipmentName} — ${eq.taskType}`,
        subtitle: `Assigned: ${eq.technician}`,
        dueDate: eq.nextDueAt,
        daysRemaining: days,
        severity,
        badgeLabel,
        targetSubTab: 'equipment_maintenance',
      });
    }
  }

  items.sort((a, b) => a.daysRemaining - b.daysRemaining || a.title.localeCompare(b.title));

  return {
    leadWindowDays,
    totalUrgent30d: items.length,
    expiredCount: items.filter((i) => i.severity === 'EXPIRED').length,
    critical7dCount: items.filter((i) => i.severity === 'CRITICAL').length,
    expiringWithin30dCount: items.filter((i) => i.severity === 'WARNING_30D').length,
    licencesExpiring30d: items.filter((i) => i.itemKind === 'regulatory_licence').length,
    inspectionsDue30d: items.filter((i) => i.itemKind === 'facility_inspection').length,
    equipmentDue30d: items.filter((i) => i.itemKind === 'equipment_maintenance').length,
    items,
  };
}

export function computeNextScheduledRunIso(
  cadence: AuditScheduleCadence,
  fromIso: string = new Date().toISOString()
): string {
  const baseMs = Date.parse(fromIso);
  const start = Number.isNaN(baseMs) ? Date.now() : baseMs;
  return new Date(start + CADENCE_INTERVAL_MS[cadence]).toISOString();
}

export function isAuditScheduleDue(
  schedule: Pick<ComplianceAuditScheduleRecord, 'enabled' | 'nextRunAt'>,
  nowMs: number = Date.now()
): boolean {
  if (!schedule.enabled) return false;
  if (!schedule.nextRunAt) return true;
  const nextMs = Date.parse(schedule.nextRunAt);
  if (Number.isNaN(nextMs)) return true;
  return nextMs <= nowMs;
}

export function buildDefaultAuditSchedule(params: {
  restaurantId: number;
  organisationId: number;
  ownerUid: string;
  outletId?: string;
}): ComplianceAuditScheduleRecord {
  const now = new Date().toISOString();
  return {
    id: `sched_audit_${params.restaurantId}`,
    restaurantId: params.restaurantId,
    organisationId: params.organisationId,
    ownerUid: params.ownerUid,
    outletId: params.outletId || 'valayapatty-main',
    recordKind: 'audit_schedule',
    enabled: true,
    cadence: 'DAILY',
    leadWindowDays: 30,
    notifyRoles: ['owner', 'administrator', 'manager'],
    lastRunAt: null,
    nextRunAt: now,
    lastRunSummary: null,
    createdAt: now,
    updatedAt: now,
  };
}

/** Atomic schedule creation/update without direct reads of absent documents.
 * Keep the existing restaurant-wide ID; a different outlet cannot take it over. */
export async function mutateScopedComplianceSchedule(params: {
  ownerUid: string; organisationId: number; restaurantId: number; outletId: string;
  idToken: string; adapter?: PbosPersistenceAdapter; requireExisting?: boolean;
}, mutate: (current: ComplianceAuditScheduleRecord) => ComplianceAuditScheduleRecord): Promise<{
  before: ComplianceAuditScheduleRecord; after: ComplianceAuditScheduleRecord;
}> {
  if (!params.ownerUid || !params.outletId || !Number.isInteger(params.organisationId) || params.organisationId <= 0 ||
      !Number.isInteger(params.restaurantId) || params.restaurantId <= 0 || (!params.idToken && !params.adapter)) {
    throw new PbosPersistenceError('AUDIT_SCOPE_REQUIRED', 'Verified schedule scope required.', 403);
  }
  const adapter = params.adapter ?? resolvePbosPersistenceAdapter(params.idToken, {
    ownerUid: params.ownerUid, organisationId: params.organisationId,
  });
  const id = `sched_audit_${params.restaurantId}`;
  return adapter.runTransaction(async tx => {
    const rows = await tx.list<ComplianceAuditScheduleRecord>(COL_COMPLIANCE, { field: 'ownerUid', value: params.ownerUid });
    const existing = rows.find(row => row.id === id)?.data;
    if (existing && (!belongsToFacilitiesScope(existing, params.ownerUid, params.organisationId, params.restaurantId, params.outletId) ||
        existing.id !== id || existing.recordKind !== 'audit_schedule')) {
      throw new PbosPersistenceError('AUDIT_SCOPE_MISMATCH', 'Audit schedule scope mismatch; owner review required.', 409);
    }
    if (!existing && params.requireExisting) throw new PbosPersistenceError('AUDIT_SCHEDULE_MISSING', 'Audit schedule no longer exists.', 409);
    const before = existing ?? buildDefaultAuditSchedule(params);
    const after = mutate(before);
    if (!belongsToFacilitiesScope(after, params.ownerUid, params.organisationId, params.restaurantId, params.outletId) ||
        after.id !== id || after.recordKind !== 'audit_schedule') {
      throw new PbosPersistenceError('AUDIT_SCOPE_MISMATCH', 'Audit schedule scope mismatch.', 409);
    }
    if (!existing) tx.create(COL_COMPLIANCE, id, after);
    else if (after !== before) tx.set(COL_COMPLIANCE, id, after);
    return { before, after };
  });
}

export async function resolveManagerRecipients(params: {
  organisationId: number;
  ownerUid: string;
  ownerEmail?: string | null;
  notifyRoles: readonly string[];
  idToken: string;
}): Promise<ManagerRecipient[]> {
  const roleSet = new Set(params.notifyRoles.map((r) => r.toLowerCase()));
  const members = await queryCollection<Record<string, any>>(
    `organisations/${params.organisationId}`,
    'members',
    [{ field: 'ownerUid', op: 'EQUAL', value: params.ownerUid }],
    params.idToken
  ).catch(() => []);

  const recipients: ManagerRecipient[] = [];
  const seenEmails = new Set<string>();

  for (const m of members) {
    if (String(m.status || 'active').toLowerCase() === 'suspended') continue;
    const role = String(m.role || '').toLowerCase();
    if (!roleSet.has(role)) continue;
    const email = String(m.email || '').trim().toLowerCase();
    if (!email || seenEmails.has(email)) continue;
    seenEmails.add(email);
    recipients.push({
      uid: String(m.userUid || m.id || params.ownerUid),
      email,
      displayName: String(m.displayName || email),
      role,
    });
  }

  if (recipients.length === 0 && params.ownerEmail) {
    recipients.push({
      uid: params.ownerUid,
      email: params.ownerEmail.toLowerCase(),
      displayName: params.ownerEmail,
      role: 'owner',
    });
  }

  return recipients;
}

export function buildNotificationDedupeKey(
  restaurantId: number,
  itemId: string,
  dayIso: string
): string {
  return `comp_${restaurantId}_${itemId}_${dayIso.slice(0, 10)}`;
}

/**
 * Executes an automated compliance audit sweep for a restaurant:
 * 1. Scans licences, facility inspections, and equipment maintenance due within leadWindowDays.
 * 2. Resolves active managers/admins/owners for notification dispatch.
 * 3. Creates deduplicated manager alert records + tenant in-app notifications.
 * 4. Persists updated recurring schedule timestamps and writes an immutable audit log entry.
 */
export async function executeAutomatedComplianceAuditCheck(params: {
  organisationId: number;
  restaurantId: number;
  ownerUid: string;
  actorUid: string;
  actorEmail?: string | null;
  actorRole?: string | null;
  outletId?: string;
  idToken: string;
  trigger: 'scheduled' | 'auto_due' | 'manual';
  forceNotify?: boolean;
}): Promise<{
  summary: ComplianceDeadlineSummary;
  schedule: ComplianceAuditScheduleRecord;
  run: ComplianceAuditRunSummary;
  createdAlerts: ComplianceManagerNotificationRecord[];
  recipients: ManagerRecipient[];
}> {
  const outletId = params.outletId || 'valayapatty-main';
  const scheduleScope = { ownerUid: params.ownerUid, organisationId: params.organisationId,
    restaurantId: params.restaurantId, outletId, idToken: params.idToken };
  const { after: schedule } = await mutateScopedComplianceSchedule(scheduleScope, current => current);
  if (params.trigger !== 'manual' && (!schedule.enabled || !isAuditScheduleDue(schedule))) {
    throw new PbosPersistenceError('AUDIT_NOT_DUE', 'Audit schedule disabled or not due.', 409);
  }
  const [rawComplianceDocs, rawEquipmentDocs] = await Promise.all([
    queryCollection<Record<string, any>>(
      null,
      COL_COMPLIANCE,
      [{ field: 'ownerUid', op: 'EQUAL', value: params.ownerUid }],
      params.idToken
    ).catch(() => []),
    queryCollection<EquipmentMaintenanceRecord>(
      null,
      COL_EQUIPMENT,
      [{ field: 'ownerUid', op: 'EQUAL', value: params.ownerUid }],
      params.idToken
    ).catch(() => []),
  ]);

  const belongs = (doc: Record<string, any>) =>
    belongsToFacilitiesScope(doc, params.ownerUid, params.organisationId, params.restaurantId, outletId);

  const scopedCompliance = rawComplianceDocs.filter(belongs);
  const scopedEquipment = rawEquipmentDocs.filter(belongs);

  const licences = scopedCompliance.filter(
    (d) =>
      d.recordKind !== 'inspection' &&
      d.recordKind !== 'audit_schedule' &&
      d.recordKind !== 'manager_alert'
  ) as ComplianceLicenceRecord[];

  const inspections = scopedCompliance.filter(
    (d) => d.recordKind === 'inspection'
  ) as FacilityInspectionRecord[];

  const existingAlerts = scopedCompliance.filter(
    (d) => d.recordKind === 'manager_alert'
  ) as ComplianceManagerNotificationRecord[];

  const nowIso = new Date().toISOString();
  const todayIso = nowIso.slice(0, 10);
  const runId = `audit_run_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

  const deadlineSummary = evaluateUpcomingComplianceDeadlines({
    licences,
    inspections,
    equipment: scopedEquipment,
    leadWindowDays: schedule.leadWindowDays,
    referenceDateIso: nowIso,
  });

  const recipients = await resolveManagerRecipients({
    organisationId: params.organisationId,
    ownerUid: params.ownerUid,
    ownerEmail: params.actorEmail,
    notifyRoles: schedule.notifyRoles,
    idToken: params.idToken,
  });

  const existingDedupeKeys = new Set(existingAlerts.map((a) => a.dedupeKey));
  const createdAlerts: ComplianceManagerNotificationRecord[] = [];

  for (const item of deadlineSummary.items) {
    const dedupeKey = buildNotificationDedupeKey(params.restaurantId, item.id, todayIso);
    if (!params.forceNotify && existingDedupeKeys.has(dedupeKey)) {
      continue;
    }

    const alertId = `alert_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const kindLabel =
      item.itemKind === 'regulatory_licence'
        ? 'Regulatory Licence'
        : item.itemKind === 'facility_inspection'
          ? 'Regulatory Inspection'
          : 'Equipment Safety Check';

    const title = `${item.badgeLabel}: ${item.title}`;
    const message = `${kindLabel} "${item.title}" (${item.subtitle}) is due on ${item.dueDate} (${
      item.daysRemaining <= 0
        ? `${Math.abs(item.daysRemaining)} days overdue`
        : `${item.daysRemaining} days remaining`
    }). Manager action required.`;

    const alertDoc: ComplianceManagerNotificationRecord = {
      id: alertId,
      restaurantId: params.restaurantId,
      organisationId: params.organisationId,
      ownerUid: params.ownerUid,
      outletId,
      recordKind: 'manager_alert',
      dedupeKey,
      runId,
      itemId: item.id,
      itemKind: item.itemKind,
      severity: item.severity,
      title: title.slice(0, 220),
      message: message.slice(0, 600),
      dueDate: item.dueDate,
      daysRemaining: item.daysRemaining,
      recipientEmails: recipients.map((r) => r.email).slice(0, 20),
      recipientRoles: Array.from(new Set(recipients.map((r) => r.role))),
      acknowledged: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await setDoc(`${COL_COMPLIANCE}/${alertId}`, alertDoc, params.idToken);
    createdAlerts.push(alertDoc);
    existingDedupeKeys.add(dedupeKey);

    // Mirror into restaurants/{restaurantId}/notifications for workspace-wide visibility
    try {
      const notifId = nextNumericId();
      await setDoc(
        `restaurants/${params.restaurantId}/notifications/${notifId}`,
        {
          id: notifId,
          restaurantId: params.restaurantId,
          ownerUid: params.ownerUid,
          type:
            item.severity === 'EXPIRED'
              ? 'compliance_expired'
              : 'compliance_deadline_30d',
          title: title.slice(0, 240),
          message: message.slice(0, 1000),
          isRead: false,
          targetModule: `facilities_utilities:${item.targetSubTab}`,
          createdAt: nowIso,
        },
        params.idToken
      );
    } catch {
      // Non-fatal if notification subcollection write is unavailable
    }
  }

  const runSummary: ComplianceAuditRunSummary = {
    runId,
    ranAt: nowIso,
    trigger: params.trigger,
    scannedLicences: licences.length,
    scannedInspections: inspections.length,
    scannedEquipment: scopedEquipment.length,
    flaggedCount: deadlineSummary.totalUrgent30d,
    notificationsDispatched: createdAlerts.length,
    notifiedManagersCount: recipients.length,
  };

  // Do not overwrite concurrent changes to enabled, cadence or notification preferences.
  const { after: updatedSchedule } = await mutateScopedComplianceSchedule(
    { ...scheduleScope, requireExisting: true }, current => ({
      ...current,
      lastRunAt: nowIso,
      nextRunAt: current.enabled ? computeNextScheduledRunIso(current.cadence, nowIso) : null,
      lastRunSummary: runSummary,
      updatedAt: nowIso,
    })
  );

  await recordComplianceAuditEvent({
    organisationId: params.organisationId,
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail || null,
    actorRole: params.actorRole || 'system',
    outletId,
    domain: 'facility_inspection',
    action:
      createdAlerts.length > 0
        ? 'facility.inspection.deadline_alert_sent'
        : 'compliance.automated_audit.completed',
    entityType: 'facility_inspection',
    entityId: runId,
    targetLabel: `Automated Compliance Audit (${schedule.cadence}, ${schedule.leadWindowDays}d window)`,
    summary: `Automated ${params.trigger} audit scanned ${licences.length} licences, ${inspections.length} inspections, and ${scopedEquipment.length} equipment checks: ${deadlineSummary.totalUrgent30d} within ${schedule.leadWindowDays}d, ${createdAlerts.length} manager alert(s) dispatched to ${recipients.length} manager(s).`,
    outcome: 'success',
    extraMetadata: {
      trigger: params.trigger,
      flaggedCount: deadlineSummary.totalUrgent30d,
      notificationsDispatched: createdAlerts.length,
      notifiedManagers: recipients.map((r) => r.email).slice(0, 10),
    },
    idToken: params.idToken,
  }).catch(() => {});

  return {
    summary: deadlineSummary,
    schedule: updatedSchedule,
    run: runSummary,
    createdAlerts,
    recipients,
  };
}

// ============================================================================
// BACKGROUND RECURRING AUDIT CHECK SCHEDULER
// ============================================================================
interface RegisteredAuditContext {
  organisationId: number;
  restaurantId: number;
  ownerUid: string;
  actorUid: string;
  actorEmail: string | null;
  outletId: string;
  idToken: string;
  nextRunAtMs: number;
  enabled: boolean;
  registeredAtMs: number;
}

const activeAuditContexts = new Map<string, RegisteredAuditContext>();
let schedulerTimer: ReturnType<typeof setInterval> | null = null;
const SCHEDULER_TICK_MS = 15 * 60 * 1000; // Check due schedules every 15 minutes
const TOKEN_FRESHNESS_MAX_MS = 50 * 60 * 1000; // Firebase ID tokens are valid for 60 min

export function registerComplianceAuditContext(ctx: {
  organisationId: number;
  restaurantId: number;
  ownerUid: string;
  actorUid: string;
  actorEmail?: string | null;
  outletId?: string;
  idToken: string;
  nextRunAt: string | null;
  enabled: boolean;
}): void {
  const key = JSON.stringify([ctx.ownerUid, ctx.organisationId, ctx.restaurantId, ctx.outletId || 'valayapatty-main']);
  const nextMs = ctx.nextRunAt ? Date.parse(ctx.nextRunAt) : Date.now();
  activeAuditContexts.set(key, {
    organisationId: ctx.organisationId,
    restaurantId: ctx.restaurantId,
    ownerUid: ctx.ownerUid,
    actorUid: ctx.actorUid,
    actorEmail: ctx.actorEmail || null,
    outletId: ctx.outletId || 'valayapatty-main',
    idToken: ctx.idToken,
    nextRunAtMs: Number.isNaN(nextMs) ? Date.now() : nextMs,
    enabled: ctx.enabled,
    registeredAtMs: Date.now(),
  });
}

export function startComplianceDeadlineScheduler(): void {
  if (schedulerTimer || process.env.NODE_ENV === 'test') return;
  schedulerTimer = setInterval(async () => {
    const nowMs = Date.now();
    for (const [key, ctx] of activeAuditContexts.entries()) {
      if (!ctx.enabled) continue;
      if (nowMs - ctx.registeredAtMs > TOKEN_FRESHNESS_MAX_MS) {
        activeAuditContexts.delete(key);
        continue;
      }
      if (ctx.nextRunAtMs > nowMs) continue;

      try {
        const res = await executeAutomatedComplianceAuditCheck({
          organisationId: ctx.organisationId,
          restaurantId: ctx.restaurantId,
          ownerUid: ctx.ownerUid,
          actorUid: ctx.actorUid,
          actorEmail: ctx.actorEmail,
          actorRole: 'system',
          outletId: ctx.outletId,
          idToken: ctx.idToken,
          trigger: 'scheduled',
        });
        ctx.nextRunAtMs = res.schedule.nextRunAt
          ? Date.parse(res.schedule.nextRunAt)
          : nowMs + CADENCE_INTERVAL_MS.DAILY;
      } catch (err) {
        console.warn(
          `[compliance-scheduler] Deferred scheduled sweep for ${key}:`,
          err instanceof Error ? err.message : 'unavailable'
        );
      }
    }
  }, SCHEDULER_TICK_MS);
  if (typeof schedulerTimer.unref === 'function') {
    schedulerTimer.unref();
  }
}
