import crypto from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { verifyOutletAccess, DEFAULT_PBOS_OUTLET_ID } from '../lib/pbos-rbac.ts';
import { PbosPersistenceError } from '../services/pbos-firestore-store.ts';
import {
  deleteDoc,
  getDoc,
  queryCollection,
  setDoc,
} from '../db/firestore-rest.ts';
import {
  requireAuth,
  requireRole,
  verifyRestaurantTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  computeFieldChanges,
  listComplianceAuditTrail,
  recordComplianceAuditEvent,
  serializeComplianceAuditToCsv,
  serializeComplianceAuditToJson,
  type ComplianceAuditDomain,
  type ComplianceFieldChange,
} from '../services/compliance-audit-service.ts';
import {
  buildDefaultAuditSchedule,
  computeNextScheduledRunIso,
  evaluateUpcomingComplianceDeadlines,
  executeAutomatedComplianceAuditCheck,
  isAuditScheduleDue,
  mutateScopedComplianceSchedule,
  registerComplianceAuditContext,
  resolveManagerRecipients,
  type AuditScheduleCadence,
  type ComplianceAuditScheduleRecord,
  type ComplianceManagerNotificationRecord,
} from '../services/compliance-deadline-monitor.ts';
import {
  belongsToFacilitiesScope as belongsToTenant,
  computeNextRenewalExpiry,
  DEFAULT_CLOSING_CHECKLIST_ITEMS,
  DEFAULT_OPENING_CHECKLIST_ITEMS,
  evaluateComplianceLicence,
  evaluateMaintenanceStatus,
  isPrivacyExcludedCameraZone,
  isProtectedCriticalEquipment,
  isValidIsoDate,
  type CctvCameraRecord,
  type ComplianceLicenceRecord,
  type DailyChecklistItem,
  type DailyChecklistRecord,
  type EnergyDeviceRecord,
  type EquipmentMaintenanceRecord,
  type FacilityInspectionRecord,
  type FacilityInspectionResult,
  type FacilityInspectionType,
  type HousekeepingTaskRecord,
} from '../services/compliance-facilities-service.ts';

export const complianceFacilitiesRouter = Router();

const requireRestaurantTenant: RequestHandler = async (req, res, next) => {
  try {
    const authReq = req as AuthRequest;
    const restaurantId = Number(req.params.restaurantId);
    if (!Number.isInteger(restaurantId) || restaurantId <= 0) {
      return res.status(400).json({ error: 'Invalid restaurantId parameter.' });
    }
    const restaurant = await verifyRestaurantTenant(
      restaurantId,
      authReq.organisationId!,
      authReq.idToken
    );
    if (!restaurant) {
      return res.status(403).json({ error: 'Restaurant not found or access denied.' });
    }
    const requested = [req.headers['x-outlet-id'], req.query.outletId, req.body?.outletId]
      .filter(value => value !== undefined && value !== null)
      .map(value => typeof value === 'string' ? value.trim().toLowerCase() : '');
    if (requested.some(value => !/^[a-z0-9_-]{2,64}$/.test(value)) || new Set(requested).size > 1) {
      return res.status(400).json({ error: 'Invalid or conflicting outlet scope.' });
    }
    const access = verifyOutletAccess({ role: authReq.memberRole,
      requestedOutletId: requested[0] || DEFAULT_PBOS_OUTLET_ID,
      assignedOutletIds: authReq.assignedOutletIds, authorizedOutletIds: authReq.authorizedOutletIds });
    if (!access.allowed) return res.status(403).json({ error: 'Verified outlet access required.' });
    authReq.outletId = access.outletId;
    next();
  } catch (err: any) {
    return res.status(503).json({ error: err?.message || 'Failed to verify restaurant tenant.' });
  }
};

const COL_COMPLIANCE = 'pbosFacilitiesCompliance';
const COL_CCTV = 'pbosFacilitiesCctv';
const COL_ENERGY = 'pbosFacilitiesEbReadings';
const COL_EQUIPMENT = 'pbosFacilitiesEquipment';
const COL_HOUSEKEEPING = 'pbosFacilitiesGasWater';

const VALID_INSPECTION_TYPES = new Set<FacilityInspectionType>([
  'FSSAI_HYGIENE',
  'FIRE_SAFETY',
  'MUNICIPAL_TRADE',
  'EQUIPMENT_SAFETY',
  'INTERNAL_SANITATION',
]);

const VALID_INSPECTION_RESULTS = new Set<FacilityInspectionResult>([
  'PASS',
  'PASS_WITH_OBSERVATIONS',
  'ACTION_REQUIRED',
  'FAIL',
]);

function makeDocId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function getOutletId(req: AuthRequest): string {
  if (!req.outletId) throw new Error('Verified outlet scope required.');
  return req.outletId;
}

async function listTenantFacilitiesDocs<T extends Record<string, any>>(
  collection: string,
  req: AuthRequest,
  restaurantId: number
): Promise<T[]> {
  const uid = req.user!.uid;
  const orgId = req.organisationId!;
  const rows = await queryCollection<T>(
    null,
    collection,
    [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
    req.idToken!
  );
  return rows.filter((row) => belongsToTenant(row, uid, orgId, restaurantId, getOutletId(req)));
}

async function safeRecordAudit(
  req: AuthRequest,
  restaurantId: number,
  params: {
    outletId?: string;
    domain: ComplianceAuditDomain;
    action: string;
    entityType: string;
    entityId: string;
    targetLabel: string;
    summary: string;
    outcome?: 'success' | 'failure' | 'denied' | 'blocked';
    previousExpiryDate?: string | null;
    newExpiryDate?: string | null;
    changes?: ComplianceFieldChange[];
    extraMetadata?: Record<string, unknown>;
  }
): Promise<void> {
  try {
    await recordComplianceAuditEvent({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: req.ownerUid || req.user!.uid,
      actorUid: req.user!.uid,
      actorEmail: req.user!.email || null,
      actorRole: req.memberRole || null,
      outletId: params.outletId || getOutletId(req),
      domain: params.domain,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      targetLabel: params.targetLabel,
      summary: params.summary,
      outcome: params.outcome || 'success',
      previousExpiryDate: params.previousExpiryDate,
      newExpiryDate: params.newExpiryDate,
      changes: params.changes,
      extraMetadata: params.extraMetadata,
      idToken: req.idToken,
    });
  } catch (auditErr) {
    console.warn(
      '[compliance-facilities] Audit trail write skipped:',
      auditErr instanceof Error ? auditErr.message : 'unavailable'
    );
  }
}

function parseDomainFilter(raw: unknown): ComplianceAuditDomain | 'all' {
  const val = String(raw || 'all').trim().toLowerCase();
  if (val === 'regulatory_licence' || val === 'expiry_date' || val === 'facility_inspection') {
    return val;
  }
  return 'all';
}

// ============================================================================
// 1. STATUTORY COMPLIANCE & LICENCES REGISTER
// ============================================================================
complianceFacilitiesRouter.get(
  '/restaurants/:restaurantId/facilities/compliance',
  requireAuth,
  requireRole(['owner', 'administrator', 'manager']),
  requireRestaurantTenant,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const records = await listTenantFacilitiesDocs<ComplianceLicenceRecord & { recordKind?: string }>(
        COL_COMPLIANCE,
        req,
        restaurantId
      );
      const licencesOnly = records.filter(
        (doc) => !doc.recordKind || doc.recordKind === 'licence'
      );
      const nowIso = new Date().toISOString();
      const items = licencesOnly
        .map((licence) => ({
          ...licence,
          evaluation: evaluateComplianceLicence(licence, nowIso),
        }))
        .sort((a, b) => a.evaluation.daysRemaining - b.evaluation.daysRemaining);

      const summary = {
        totalCount: items.length,
        expiredCount: items.filter((i) => i.evaluation.computedStatus === 'EXPIRED').length,
        expiringSoonCount: items.filter((i) => i.evaluation.computedStatus === 'EXPIRING_SOON').length,
        activeCount: items.filter((i) => i.evaluation.computedStatus === 'ACTIVE').length,
        annualRenewalBudgetPaise: items.reduce((s, i) => s + (Number(i.renewalFeePaise) || 0), 0),
      };

      res.json({ items, summary });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load compliance register.' });
    }
  }
);

complianceFacilitiesRouter.post(
  '/restaurants/:restaurantId/facilities/compliance',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const name = String(req.body?.name || '').trim();
      const licenceNumber = String(req.body?.licenceNumber || '').trim();
      const authority = String(req.body?.authority || '').trim();
      const expiryDate = String(req.body?.expiryDate || '').trim();
      const renewalFeePaise = Math.max(0, Math.round(Number(req.body?.renewalFeePaise ?? 0) || 0));
      const notes = String(req.body?.notes || '').trim().slice(0, 500);

      if (!name || !licenceNumber || !authority) {
        return res.status(400).json({ error: 'Name, registration number, and authority are required.' });
      }
      if (!isValidIsoDate(expiryDate)) {
        return res.status(400).json({ error: 'Valid expiry date (YYYY-MM-DD) is required.' });
      }

      const id = makeDocId('lic');
      const now = new Date().toISOString();
      const evalResult = evaluateComplianceLicence({ id, expiryDate }, now);
      const record: ComplianceLicenceRecord = {
        id,
        restaurantId,
        organisationId: req.organisationId!,
        ownerUid: req.user!.uid,
        outletId: getOutletId(req),
        name: name.slice(0, 160),
        licenceNumber: licenceNumber.slice(0, 120),
        authority: authority.slice(0, 160),
        expiryDate,
        renewalFeePaise,
        notes: notes || undefined,
        status: evalResult.computedStatus,
        createdAt: now,
        updatedAt: now,
      };

      await setDoc(`${COL_COMPLIANCE}/${id}`, record, req.idToken!);
      await safeRecordAudit(req, restaurantId, {
        outletId: record.outletId,
        domain: 'regulatory_licence',
        action: 'compliance.licence.created',
        entityType: 'regulatory_licence',
        entityId: id,
        targetLabel: `${record.name} (${record.licenceNumber})`,
        summary: `Registered regulatory licence ${record.name} (${record.licenceNumber}) with expiry ${record.expiryDate}.`,
        newExpiryDate: record.expiryDate,
        changes: computeFieldChanges(null, record as unknown as Record<string, unknown>, [
          'name',
          'licenceNumber',
          'authority',
          'expiryDate',
          'renewalFeePaise',
          'status',
          'notes',
        ]),
        extraMetadata: {
          authority: record.authority,
          licenceNumber: record.licenceNumber,
          alertTier: evalResult.alertTier,
        },
      });

      res.status(201).json({ item: { ...record, evaluation: evalResult } });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to register statutory licence.' });
    }
  }
);

complianceFacilitiesRouter.patch(
  '/restaurants/:restaurantId/facilities/compliance/:licenceId',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const licenceId = String(req.params.licenceId || '').trim();
      if (!/^[a-zA-Z0-9_.+:\-]+$/.test(licenceId)) {
        return res.status(400).json({ error: 'Invalid licence identifier.' });
      }
      const existing = await getDoc<ComplianceLicenceRecord & { recordKind?: string }>(
        `${COL_COMPLIANCE}/${licenceId}`,
        req.idToken!
      );
      if (
        !belongsToTenant(existing, req.user!.uid, req.organisationId!, restaurantId, getOutletId(req)) ||
        (existing?.recordKind && existing.recordKind !== 'licence')
      ) {
        return res.status(404).json({ error: 'Licence record not found.' });
      }

      const name =
        req.body?.name !== undefined ? String(req.body.name).trim().slice(0, 160) : existing!.name;
      const licenceNumber =
        req.body?.licenceNumber !== undefined
          ? String(req.body.licenceNumber).trim().slice(0, 120)
          : existing!.licenceNumber;
      const authority =
        req.body?.authority !== undefined
          ? String(req.body.authority).trim().slice(0, 160)
          : existing!.authority;
      const expiryDate =
        req.body?.expiryDate !== undefined ? String(req.body.expiryDate).trim() : existing!.expiryDate;
      const renewalFeePaise =
        req.body?.renewalFeePaise !== undefined
          ? Math.max(0, Math.round(Number(req.body.renewalFeePaise) || 0))
          : existing!.renewalFeePaise;
      const notes =
        req.body?.notes !== undefined
          ? String(req.body.notes).trim().slice(0, 500)
          : existing!.notes || '';

      if (!name || !licenceNumber || !authority) {
        return res.status(400).json({ error: 'Name, registration number, and authority are required.' });
      }
      if (!isValidIsoDate(expiryDate)) {
        return res.status(400).json({ error: 'Valid expiry date (YYYY-MM-DD) is required.' });
      }

      const now = new Date().toISOString();
      const prevEval = evaluateComplianceLicence({ id: licenceId, expiryDate: existing!.expiryDate }, now);
      const nextEval = evaluateComplianceLicence({ id: licenceId, expiryDate }, now);
      const updated: ComplianceLicenceRecord = {
        ...existing!,
        name,
        licenceNumber,
        authority,
        expiryDate,
        renewalFeePaise,
        notes: notes || undefined,
        status: nextEval.computedStatus,
        updatedAt: now,
      };

      const changes = computeFieldChanges(
        existing as unknown as Record<string, unknown>,
        updated as unknown as Record<string, unknown>,
        ['name', 'licenceNumber', 'authority', 'expiryDate', 'renewalFeePaise', 'status', 'notes']
      );

      if (changes.length === 0) {
        return res.json({ item: { ...updated, evaluation: nextEval } });
      }

      await setDoc(`${COL_COMPLIANCE}/${licenceId}`, updated, req.idToken!);
      const expiryChanged = existing!.expiryDate !== updated.expiryDate;
      await safeRecordAudit(req, restaurantId, {
        outletId: updated.outletId,
        domain: expiryChanged ? 'expiry_date' : 'regulatory_licence',
        action: expiryChanged ? 'compliance.expiry_date.updated' : 'compliance.licence.updated',
        entityType: expiryChanged ? 'compliance_expiry' : 'regulatory_licence',
        entityId: licenceId,
        targetLabel: `${updated.name} (${updated.licenceNumber})`,
        summary: expiryChanged
          ? `Updated ${updated.name} expiry date from ${existing!.expiryDate} to ${updated.expiryDate}.`
          : `Updated regulatory licence details for ${updated.name} (${changes.map((c) => c.field).join(', ')}).`,
        previousExpiryDate: existing!.expiryDate,
        newExpiryDate: updated.expiryDate,
        changes,
        extraMetadata: {
          previousAlertTier: prevEval.alertTier,
          newAlertTier: nextEval.alertTier,
          authority: updated.authority,
          licenceNumber: updated.licenceNumber,
        },
      });

      res.json({ item: { ...updated, evaluation: nextEval } });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to update statutory licence.' });
    }
  }
);

complianceFacilitiesRouter.post(
  '/restaurants/:restaurantId/facilities/compliance/:licenceId/renew',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const licenceId = String(req.params.licenceId || '').trim();
      if (!/^[a-zA-Z0-9_.+:\-]+$/.test(licenceId)) {
        return res.status(400).json({ error: 'Invalid licence identifier.' });
      }
      const existing = await getDoc<ComplianceLicenceRecord & { recordKind?: string }>(
        `${COL_COMPLIANCE}/${licenceId}`,
        req.idToken!
      );
      if (
        !belongsToTenant(existing, req.user!.uid, req.organisationId!, restaurantId, getOutletId(req)) ||
        (existing?.recordKind && existing.recordKind !== 'licence')
      ) {
        return res.status(404).json({ error: 'Licence record not found.' });
      }

      const requestedExpiry = req.body?.nextExpiryDate ? String(req.body.nextExpiryDate).trim() : '';
      const nextExpiry = requestedExpiry
        ? isValidIsoDate(requestedExpiry)
          ? requestedExpiry
          : null
        : computeNextRenewalExpiry(existing!.expiryDate, Number(req.body?.years || 1));

      if (!nextExpiry) {
        return res.status(400).json({ error: 'Invalid renewal expiry date.' });
      }

      const now = new Date().toISOString();
      const prevEval = evaluateComplianceLicence({ id: licenceId, expiryDate: existing!.expiryDate }, now);
      const evalResult = evaluateComplianceLicence({ id: licenceId, expiryDate: nextExpiry }, now);
      const updated: ComplianceLicenceRecord = {
        ...existing!,
        expiryDate: nextExpiry,
        status: evalResult.computedStatus,
        updatedAt: now,
      };
      await setDoc(`${COL_COMPLIANCE}/${licenceId}`, updated, req.idToken!);
      await safeRecordAudit(req, restaurantId, {
        outletId: updated.outletId,
        domain: 'expiry_date',
        action: 'compliance.expiry_date.renewed',
        entityType: 'compliance_expiry',
        entityId: licenceId,
        targetLabel: `${updated.name} (${updated.licenceNumber})`,
        summary: `Renewed ${updated.name} (${updated.licenceNumber}): expiry extended from ${existing!.expiryDate} to ${nextExpiry}.`,
        previousExpiryDate: existing!.expiryDate,
        newExpiryDate: nextExpiry,
        changes: computeFieldChanges(
          existing as unknown as Record<string, unknown>,
          updated as unknown as Record<string, unknown>,
          ['expiryDate', 'status']
        ),
        extraMetadata: {
          previousAlertTier: prevEval.alertTier,
          newAlertTier: evalResult.alertTier,
          authority: updated.authority,
        },
      });

      res.json({ item: { ...updated, evaluation: evalResult } });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to renew licence.' });
    }
  }
);

complianceFacilitiesRouter.delete(
  '/restaurants/:restaurantId/facilities/compliance/:licenceId',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const licenceId = String(req.params.licenceId || '').trim();
      if (!/^[a-zA-Z0-9_.+:\-]+$/.test(licenceId)) {
        return res.status(400).json({ error: 'Invalid licence identifier.' });
      }
      const existing = await getDoc<ComplianceLicenceRecord & { recordKind?: string }>(
        `${COL_COMPLIANCE}/${licenceId}`,
        req.idToken!
      );
      if (
        !belongsToTenant(existing, req.user!.uid, req.organisationId!, restaurantId, getOutletId(req)) ||
        (existing?.recordKind && existing.recordKind !== 'licence')
      ) {
        return res.status(404).json({ error: 'Licence record not found.' });
      }
      await deleteDoc(`${COL_COMPLIANCE}/${licenceId}`, req.idToken!);
      await safeRecordAudit(req, restaurantId, {
        outletId: existing!.outletId,
        domain: 'regulatory_licence',
        action: 'compliance.licence.deleted',
        entityType: 'regulatory_licence',
        entityId: licenceId,
        targetLabel: `${existing!.name} (${existing!.licenceNumber})`,
        summary: `Removed regulatory licence ${existing!.name} (${existing!.licenceNumber}, expiry ${existing!.expiryDate}) from register.`,
        previousExpiryDate: existing!.expiryDate,
        newExpiryDate: null,
        changes: computeFieldChanges(existing as unknown as Record<string, unknown>, null, [
          'name',
          'licenceNumber',
          'authority',
          'expiryDate',
          'status',
        ]),
      });

      res.json({ deleted: true, id: licenceId });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to delete licence.' });
    }
  }
);

// ============================================================================
// 1B. FORMAL FACILITY INSPECTIONS REGISTER
// ============================================================================
complianceFacilitiesRouter.get(
  '/restaurants/:restaurantId/facilities/inspections',
  requireAuth,
  requireRole(['owner', 'administrator', 'manager']),
  requireRestaurantTenant,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const records = await listTenantFacilitiesDocs<FacilityInspectionRecord & { recordKind?: string }>(
        COL_COMPLIANCE,
        req,
        restaurantId
      );
      const inspections = records
        .filter((doc): doc is FacilityInspectionRecord => doc.recordKind === 'inspection')
        .sort((a, b) => b.inspectedAt.localeCompare(a.inspectedAt) || b.createdAt.localeCompare(a.createdAt));

      res.json({ inspections });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load facility inspections.' });
    }
  }
);

complianceFacilitiesRouter.post(
  '/restaurants/:restaurantId/facilities/inspections',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const rawType = String(req.body?.inspectionType || 'FSSAI_HYGIENE').toUpperCase() as FacilityInspectionType;
      const inspectionType: FacilityInspectionType = VALID_INSPECTION_TYPES.has(rawType)
        ? rawType
        : 'FSSAI_HYGIENE';
      const rawResult = String(req.body?.result || 'PASS').toUpperCase() as FacilityInspectionResult;
      const result: FacilityInspectionResult = VALID_INSPECTION_RESULTS.has(rawResult)
        ? rawResult
        : 'PASS';

      const title = String(req.body?.title || '').trim();
      const inspectorName = String(req.body?.inspectorName || '').trim();
      const authority = String(req.body?.authority || '').trim();
      const inspectedAt = String(req.body?.inspectedAt || new Date().toISOString().slice(0, 10)).trim();
      const nextDueDateRaw = String(req.body?.nextDueDate || '').trim();
      const findings = String(req.body?.findings || '').trim().slice(0, 600);
      const correctiveAction = String(req.body?.correctiveAction || '').trim().slice(0, 600);
      const scoreRaw =
        req.body?.score !== undefined && req.body?.score !== '' && req.body?.score !== null
          ? Number(req.body.score)
          : undefined;
      const score =
        scoreRaw !== undefined && Number.isFinite(scoreRaw)
          ? Math.max(0, Math.min(100, Math.round(scoreRaw)))
          : undefined;

      if (!title || !inspectorName || !authority) {
        return res.status(400).json({ error: 'Inspection title, inspector name, and authority are required.' });
      }
      if (!isValidIsoDate(inspectedAt)) {
        return res.status(400).json({ error: 'Valid inspection date (YYYY-MM-DD) is required.' });
      }
      if (nextDueDateRaw && !isValidIsoDate(nextDueDateRaw)) {
        return res.status(400).json({ error: 'Next inspection due date must be YYYY-MM-DD.' });
      }

      const id = makeDocId('insp');
      const now = new Date().toISOString();
      const record: FacilityInspectionRecord = {
        id,
        restaurantId,
        organisationId: req.organisationId!,
        ownerUid: req.user!.uid,
        outletId: getOutletId(req),
        recordKind: 'inspection',
        inspectionType,
        title: title.slice(0, 160),
        inspectorName: inspectorName.slice(0, 120),
        authority: authority.slice(0, 160),
        inspectedAt,
        nextDueDate: nextDueDateRaw || undefined,
        score,
        result,
        findings: findings || undefined,
        correctiveAction: correctiveAction || undefined,
        createdAt: now,
        updatedAt: now,
      };

      await setDoc(`${COL_COMPLIANCE}/${id}`, record, req.idToken!);
      await safeRecordAudit(req, restaurantId, {
        outletId: record.outletId,
        domain: 'facility_inspection',
        action: 'facility.inspection.logged',
        entityType: 'facility_inspection',
        entityId: id,
        targetLabel: `${record.title} (${record.authority})`,
        summary: `Logged ${record.inspectionType} inspection "${record.title}" by ${record.inspectorName}: ${record.result}${score !== undefined ? ` (${score}/100)` : ''}${record.nextDueDate ? ` · next due ${record.nextDueDate}` : ''}.`,
        newExpiryDate: record.nextDueDate || null,
        changes: computeFieldChanges(null, record as unknown as Record<string, unknown>, [
          'inspectionType',
          'title',
          'inspectorName',
          'authority',
          'inspectedAt',
          'nextDueDate',
          'score',
          'result',
          'findings',
          'correctiveAction',
        ]),
      });

      res.status(201).json({ inspection: record });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to record facility inspection.' });
    }
  }
);

complianceFacilitiesRouter.patch(
  '/restaurants/:restaurantId/facilities/inspections/:inspectionId',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const inspectionId = String(req.params.inspectionId || '').trim();
      if (!/^[a-zA-Z0-9_.+:\-]+$/.test(inspectionId)) {
        return res.status(400).json({ error: 'Invalid inspection identifier.' });
      }
      const existing = await getDoc<FacilityInspectionRecord & { recordKind?: string }>(
        `${COL_COMPLIANCE}/${inspectionId}`,
        req.idToken!
      );
      if (
        !belongsToTenant(existing, req.user!.uid, req.organisationId!, restaurantId, getOutletId(req)) ||
        existing?.recordKind !== 'inspection'
      ) {
        return res.status(404).json({ error: 'Facility inspection not found.' });
      }

      const rawResult =
        req.body?.result !== undefined
          ? (String(req.body.result).toUpperCase() as FacilityInspectionResult)
          : existing!.result;
      const result: FacilityInspectionResult = VALID_INSPECTION_RESULTS.has(rawResult)
        ? rawResult
        : existing!.result;
      const nextDueDate =
        req.body?.nextDueDate !== undefined
          ? String(req.body.nextDueDate || '').trim()
          : existing!.nextDueDate || '';
      if (nextDueDate && !isValidIsoDate(nextDueDate)) {
        return res.status(400).json({ error: 'Next inspection due date must be YYYY-MM-DD.' });
      }
      const scoreRaw =
        req.body?.score !== undefined
          ? req.body.score === '' || req.body.score === null
            ? undefined
            : Number(req.body.score)
          : existing!.score;
      const score =
        scoreRaw !== undefined && Number.isFinite(scoreRaw)
          ? Math.max(0, Math.min(100, Math.round(scoreRaw)))
          : undefined;
      const findings =
        req.body?.findings !== undefined
          ? String(req.body.findings).trim().slice(0, 600)
          : existing!.findings || '';
      const correctiveAction =
        req.body?.correctiveAction !== undefined
          ? String(req.body.correctiveAction).trim().slice(0, 600)
          : existing!.correctiveAction || '';

      const now = new Date().toISOString();
      const updated: FacilityInspectionRecord = {
        ...existing!,
        result,
        score,
        nextDueDate: nextDueDate || undefined,
        findings: findings || undefined,
        correctiveAction: correctiveAction || undefined,
        updatedAt: now,
      };

      const changes = computeFieldChanges(
        existing as unknown as Record<string, unknown>,
        updated as unknown as Record<string, unknown>,
        ['result', 'score', 'nextDueDate', 'findings', 'correctiveAction']
      );

      if (changes.length === 0) {
        return res.json({ inspection: updated });
      }

      await setDoc(`${COL_COMPLIANCE}/${inspectionId}`, updated, req.idToken!);
      await safeRecordAudit(req, restaurantId, {
        outletId: updated.outletId,
        domain: 'facility_inspection',
        action: 'facility.inspection.updated',
        entityType: 'facility_inspection',
        entityId: inspectionId,
        targetLabel: `${updated.title} (${updated.authority})`,
        summary: `Updated inspection "${updated.title}" (${changes.map((c) => c.field).join(', ')}).`,
        previousExpiryDate: existing!.nextDueDate || null,
        newExpiryDate: updated.nextDueDate || null,
        changes,
      });

      res.json({ inspection: updated });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to update facility inspection.' });
    }
  }
);

// ============================================================================
// 2. CCTV & VISION AI + WORKFORCE INTELLIGENCE
// ============================================================================
complianceFacilitiesRouter.get(
  '/restaurants/:restaurantId/facilities/cctv-workforce',
  requireAuth,
  requireRole(['owner', 'administrator', 'manager']),
  requireRestaurantTenant,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const [cameras, orders] = await Promise.all([
        listTenantFacilitiesDocs<CctvCameraRecord>(COL_CCTV, req, restaurantId),
        queryCollection<Record<string, any>>(
          null,
          'pbosOrders',
          [{ field: 'ownerUid', op: 'EQUAL', value: req.user!.uid }],
          req.idToken!
        ).catch(() => []),
      ]);

      const scopedOrders = orders
        .filter((o) => Number(o.organisationId) === req.organisationId && Number(o.restaurantId) === restaurantId && o.outletId === getOutletId(req))
        .sort((a, b) => Date.parse(String(b.createdAt || 0)) - Date.parse(String(a.createdAt || 0)));

      const activeOrders = scopedOrders.filter((o) => o.status !== 'cancelled');
      const completedOrders = activeOrders.filter((o) => o.status === 'completed');

      res.json({
        cameras: cameras.sort((a, b) => a.name.localeCompare(b.name)),
        privacyPolicy: {
          facialRecognitionDisabled: true,
          restroomsAndBreakAreasExcluded: true,
          automatedDisciplinaryPenaltiesDisabled: true,
        },
        bookmarks: activeOrders.slice(0, 8).map((o) => ({
          id: String(o.orderId || o.id || ''),
          orderNumber: String(o.orderNumber || o.orderId || 'ORDER'),
          status: String(o.status || 'pending'),
          totalInr: Number(o.totalInr || 0),
          createdAt: String(o.createdAt || ''),
        })),
        workforceSummary: {
          recordedOrdersCount: activeOrders.length,
          completedOrdersCount: completedOrders.length,
          inQueueCount: activeOrders.filter((o) => o.status !== 'completed').length,
          kdsStatus: activeOrders.length > 0 ? 'Historical order records only; live flow not verified' : 'Live POS flow not verified',
        },
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load CCTV & workforce telemetry.' });
    }
  }
);

complianceFacilitiesRouter.post(
  '/restaurants/:restaurantId/facilities/cctv',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const name = String(req.body?.name || '').trim();
      const zone = String(req.body?.zone || '').trim();
      const protocol = String(req.body?.protocol || 'RTSP / ONVIF (Local NVR)').trim();

      if (!name || !zone) {
        return res.status(400).json({ error: 'Camera name and zone are required.' });
      }
      if (isPrivacyExcludedCameraZone(`${name} ${zone}`)) {
        await safeRecordAudit(req, restaurantId, {
          domain: 'facility_inspection',
          action: 'facility.inspection.camera_privacy_blocked',
          entityType: 'cctv_zone_compliance',
          entityId: `blocked_${Date.now()}`,
          targetLabel: `${name} (${zone})`,
          summary: `Blocked prohibited camera registration in private zone "${zone}".`,
          outcome: 'blocked',
        });
        return res.status(422).json({
          error:
            'Privacy policy violation: Cameras are strictly prohibited in restrooms, washrooms, changing rooms, and staff break areas.',
        });
      }

      const id = makeDocId('cam');
      const now = new Date().toISOString();
      const record: CctvCameraRecord = {
        id,
        restaurantId,
        organisationId: req.organisationId!,
        ownerUid: req.user!.uid,
        outletId: getOutletId(req),
        name: name.slice(0, 120),
        zone: zone.slice(0, 120),
        protocol: protocol.slice(0, 80),
        gatewayStatus: 'REQUIRES_LOCAL_GATEWAY',
        privacyExcluded: false,
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(`${COL_CCTV}/${id}`, record, req.idToken!);
      await safeRecordAudit(req, restaurantId, {
        outletId: record.outletId,
        domain: 'facility_inspection',
        action: 'facility.inspection.camera_registered',
        entityType: 'cctv_zone_compliance',
        entityId: id,
        targetLabel: `${record.name} (${record.zone})`,
        summary: `Registered approved CCTV camera zone "${record.name}" in ${record.zone}.`,
        changes: computeFieldChanges(null, record as unknown as Record<string, unknown>, [
          'name',
          'zone',
          'protocol',
          'gatewayStatus',
        ]),
      });

      res.status(201).json({ camera: record });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to register camera.' });
    }
  }
);

complianceFacilitiesRouter.delete(
  '/restaurants/:restaurantId/facilities/cctv/:cameraId',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const cameraId = String(req.params.cameraId || '').trim();
      if (!/^[a-zA-Z0-9_.+:\-]+$/.test(cameraId)) {
        return res.status(400).json({ error: 'Invalid camera identifier.' });
      }
      const existing = await getDoc<CctvCameraRecord>(`${COL_CCTV}/${cameraId}`, req.idToken!);
      if (!belongsToTenant(existing, req.user!.uid, req.organisationId!, restaurantId, getOutletId(req))) {
        return res.status(404).json({ error: 'Camera record not found.' });
      }
      await deleteDoc(`${COL_CCTV}/${cameraId}`, req.idToken!);
      await safeRecordAudit(req, restaurantId, {
        outletId: existing!.outletId,
        domain: 'facility_inspection',
        action: 'facility.inspection.camera_removed',
        entityType: 'cctv_zone_compliance',
        entityId: cameraId,
        targetLabel: `${existing!.name} (${existing!.zone})`,
        summary: `Removed CCTV camera "${existing!.name}" from zone ${existing!.zone}.`,
      });
      res.json({ deleted: true, id: cameraId });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to delete camera.' });
    }
  }
);

// ============================================================================
// 3. ENERGY AI & TARIFF MONITOR + EQUIPMENT MAINTENANCE
// ============================================================================
complianceFacilitiesRouter.get(
  '/restaurants/:restaurantId/facilities/energy-equipment',
  requireAuth,
  requireRole(['owner', 'administrator', 'manager']),
  requireRestaurantTenant,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const [devices, maintenance] = await Promise.all([
        listTenantFacilitiesDocs<EnergyDeviceRecord>(COL_ENERGY, req, restaurantId),
        listTenantFacilitiesDocs<EquipmentMaintenanceRecord>(COL_EQUIPMENT, req, restaurantId),
      ]);

      const nowIso = new Date().toISOString();
      const evaluatedMaintenance = maintenance
        .map((m) => ({
          ...m,
          status: evaluateMaintenanceStatus(m, nowIso),
        }))
        .sort((a, b) => a.nextDueAt.localeCompare(b.nextDueAt));

      res.json({
        devices: devices.sort((a, b) => a.name.localeCompare(b.name)),
        maintenance: evaluatedMaintenance,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load energy and equipment records.' });
    }
  }
);

complianceFacilitiesRouter.post(
  '/restaurants/:restaurantId/facilities/energy-devices',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const name = String(req.body?.name || '').trim();
      const equipmentType = String(req.body?.equipmentType || '').trim();
      if (!name || !equipmentType) {
        return res.status(400).json({ error: 'Equipment name and type are required.' });
      }

      const watts = Math.max(0, Number(req.body?.watts ?? 0) || 0);
      const dailyKwh = Math.max(0, Number(req.body?.dailyKwh ?? 0) || 0);
      const baselineKwh = Math.max(0, Number(req.body?.baselineKwh ?? 0) || 0);
      const voltage = Math.max(0, Number(req.body?.voltage ?? 230) || 230);
      const powerFactor = Math.min(1, Math.max(0, Number(req.body?.powerFactor ?? 0.95) || 0.95));
      const protectedAsset =
        Boolean(req.body?.isProtectedFromCutoff) ||
        isProtectedCriticalEquipment(`${name} ${equipmentType}`);
      const status: EnergyDeviceRecord['status'] =
        baselineKwh > 0 && dailyKwh > baselineKwh * 1.25 ? 'ANOMALY' : 'NORMAL';

      const id = makeDocId('eng');
      const now = new Date().toISOString();
      const record: EnergyDeviceRecord = {
        id,
        restaurantId,
        organisationId: req.organisationId!,
        ownerUid: req.user!.uid,
        outletId: getOutletId(req),
        name: name.slice(0, 120),
        equipmentType: equipmentType.slice(0, 80),
        voltage,
        powerFactor,
        watts,
        dailyKwh,
        baselineKwh,
        status,
        isProtectedFromCutoff: protectedAsset,
        hardwareConnected: false,
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(`${COL_ENERGY}/${id}`, record, req.idToken!);
      await safeRecordAudit(req, restaurantId, {
        outletId: record.outletId,
        domain: 'facility_inspection',
        action: 'facility.inspection.energy_device_registered',
        entityType: 'energy_safety_asset',
        entityId: id,
        targetLabel: `${record.name} (${record.equipmentType})`,
        summary: `Registered energy profile for ${record.name}${protectedAsset ? ' [Protected Cutoff Exemption]' : ''}.`,
        changes: computeFieldChanges(null, record as unknown as Record<string, unknown>, [
          'name',
          'equipmentType',
          'dailyKwh',
          'baselineKwh',
          'isProtectedFromCutoff',
          'status',
        ]),
      });

      res.status(201).json({ device: record });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to save energy device.' });
    }
  }
);

complianceFacilitiesRouter.post(
  '/restaurants/:restaurantId/facilities/equipment-maintenance',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const equipmentName = String(req.body?.equipmentName || '').trim();
      const taskType = String(req.body?.taskType || '').trim();
      const nextDueAt = String(req.body?.nextDueAt || '').trim();
      const technician = String(req.body?.technician || 'Unassigned').trim();
      const frequencyDays = Math.max(1, Math.min(365, Math.round(Number(req.body?.frequencyDays ?? 30) || 30)));

      if (!equipmentName || !taskType || !isValidIsoDate(nextDueAt)) {
        return res.status(400).json({
          error: 'Equipment name, task type, and valid due date (YYYY-MM-DD) are required.',
        });
      }

      const id = makeDocId('mnt');
      const now = new Date().toISOString();
      const record: EquipmentMaintenanceRecord = {
        id,
        restaurantId,
        organisationId: req.organisationId!,
        ownerUid: req.user!.uid,
        outletId: getOutletId(req),
        equipmentName: equipmentName.slice(0, 120),
        taskType: taskType.slice(0, 120),
        nextDueAt,
        frequencyDays,
        technician: technician.slice(0, 100),
        isProtectedEquipment:
          Boolean(req.body?.isProtectedEquipment) || isProtectedCriticalEquipment(equipmentName),
        status: evaluateMaintenanceStatus({ nextDueAt, status: 'SCHEDULED' }, now),
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(`${COL_EQUIPMENT}/${id}`, record, req.idToken!);
      await safeRecordAudit(req, restaurantId, {
        outletId: record.outletId,
        domain: 'facility_inspection',
        action: 'facility.inspection.maintenance_scheduled',
        entityType: 'equipment_maintenance',
        entityId: id,
        targetLabel: `${record.equipmentName} — ${record.taskType}`,
        summary: `Scheduled preventive inspection for ${record.equipmentName} (${record.taskType}) due ${record.nextDueAt}.`,
        newExpiryDate: record.nextDueAt,
        changes: computeFieldChanges(null, record as unknown as Record<string, unknown>, [
          'equipmentName',
          'taskType',
          'nextDueAt',
          'frequencyDays',
          'technician',
          'status',
        ]),
      });

      res.status(201).json({ task: record });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to schedule maintenance task.' });
    }
  }
);

complianceFacilitiesRouter.post(
  '/restaurants/:restaurantId/facilities/equipment-maintenance/:taskId/complete',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const taskId = String(req.params.taskId || '').trim();
      if (!/^[a-zA-Z0-9_.+:\-]+$/.test(taskId)) {
        return res.status(400).json({ error: 'Invalid maintenance task identifier.' });
      }
      const existing = await getDoc<EquipmentMaintenanceRecord>(
        `${COL_EQUIPMENT}/${taskId}`,
        req.idToken!
      );
      if (!belongsToTenant(existing, req.user!.uid, req.organisationId!, restaurantId, getOutletId(req))) {
        return res.status(404).json({ error: 'Maintenance task not found.' });
      }

      const now = new Date().toISOString();
      const notes = String(req.body?.notes || 'Verified during scheduled check').trim().slice(0, 400);
      const updated: EquipmentMaintenanceRecord = {
        ...existing!,
        status: 'COMPLETED',
        completionNotes: notes,
        completedAt: now,
        updatedAt: now,
      };
      await setDoc(`${COL_EQUIPMENT}/${taskId}`, updated, req.idToken!);
      await safeRecordAudit(req, restaurantId, {
        outletId: updated.outletId,
        domain: 'facility_inspection',
        action: 'facility.inspection.maintenance_completed',
        entityType: 'equipment_maintenance',
        entityId: taskId,
        targetLabel: `${updated.equipmentName} — ${updated.taskType}`,
        summary: `Completed equipment inspection for ${updated.equipmentName}: ${notes}`,
        changes: computeFieldChanges(
          existing as unknown as Record<string, unknown>,
          updated as unknown as Record<string, unknown>,
          ['status', 'completionNotes']
        ),
      });

      res.json({ task: updated });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to complete maintenance task.' });
    }
  }
);

complianceFacilitiesRouter.get(
  '/restaurants/:restaurantId/facilities/equipment-breakdowns',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const docs = await listTenantFacilitiesDocs<Record<string, unknown>>(COL_EQUIPMENT, req, restaurantId);
      const breakdowns = docs
        .filter((d) => d.recordKind === 'equipment_breakdown')
        .sort((a, b) => String(b.recordedAt || '').localeCompare(String(a.recordedAt || '')));
      const totalDowntimeMinutes = breakdowns.reduce((sum, b) => sum + (Number(b.downtimeMinutes) || 0), 0);
      res.json({ breakdowns, totalDowntimeMinutes });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load equipment breakdowns.' });
    }
  }
);

complianceFacilitiesRouter.post(
  '/restaurants/:restaurantId/facilities/equipment-breakdowns',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const equipmentName = String(req.body?.equipmentName || '').trim().slice(0, 120);
      const downtimeMinutes = Number(req.body?.downtimeMinutes);
      const severity = String(req.body?.severity || 'MEDIUM').trim().toUpperCase();
      const cause = String(req.body?.cause || '').trim().slice(0, 400);
      const correctiveAction = String(req.body?.correctiveAction || '').trim().slice(0, 400);
      if (!equipmentName) {
        return res.status(400).json({ error: 'equipmentName is required.' });
      }
      if (!Number.isFinite(downtimeMinutes) || downtimeMinutes < 0 || downtimeMinutes > 10080) {
        return res.status(400).json({ error: 'downtimeMinutes must be between 0 and 10080.' });
      }
      if (!['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(severity)) {
        return res.status(400).json({ error: 'Invalid severity level.' });
      }
      const now = new Date().toISOString();
      const outletId = getOutletId(req);
      const id = `brk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const record = {
        id,
        recordKind: 'equipment_breakdown',
        restaurantId,
        organisationId: req.organisationId!,
        outletId,
        ownerUid: req.user!.uid,
        equipmentName,
        downtimeMinutes: Math.round(downtimeMinutes),
        severity,
        cause: cause || 'Unplanned equipment fault',
        correctiveAction: correctiveAction || 'Pending technician inspection',
        recordedAt: now,
        updatedAt: now,
      };
      await setDoc(`${COL_EQUIPMENT}/${id}`, record, req.idToken!);
      await safeRecordAudit(req, restaurantId, {
        outletId,
        domain: 'facility_inspection',
        action: 'facility.equipment.breakdown_recorded',
        entityType: 'equipment_breakdown',
        entityId: id,
        targetLabel: `${equipmentName} (${severity})`,
        summary: `Recorded ${Math.round(downtimeMinutes)}m downtime for ${equipmentName}`,
        changes: [],
      });
      res.status(201).json({ breakdown: record });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to record equipment breakdown.' });
    }
  }
);

// ============================================================================
// 4. HOUSEKEEPING, HYGIENE SLA & OPENING/CLOSING CHECKLISTS
// ============================================================================
complianceFacilitiesRouter.get(
  '/restaurants/:restaurantId/facilities/housekeeping',
  requireAuth,
  requireRole(['owner', 'administrator', 'manager']),
  requireRestaurantTenant,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const allDocs = await listTenantFacilitiesDocs<HousekeepingTaskRecord | DailyChecklistRecord>(
        COL_HOUSEKEEPING,
        req,
        restaurantId
      );

      const tasks = allDocs
        .filter((d): d is HousekeepingTaskRecord => d.recordKind === 'task')
        .sort((a, b) => Date.parse(b.createdAt || '0') - Date.parse(a.createdAt || '0'));

      const checklists = allDocs
        .filter((d): d is DailyChecklistRecord => d.recordKind === 'checklist')
        .sort((a, b) => b.date.localeCompare(a.date));

      res.json({ tasks, checklists });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load housekeeping records.' });
    }
  }
);

complianceFacilitiesRouter.post(
  '/restaurants/:restaurantId/facilities/housekeeping/tasks',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const zone = String(req.body?.zone || '').trim();
      const title = String(req.body?.title || '').trim();
      const assignedTo = String(req.body?.assignedTo || 'Floor Team').trim();
      const slaMinutes = Math.max(1, Math.min(240, Math.round(Number(req.body?.slaMinutes ?? 10) || 10)));
      const rawPriority = String(req.body?.priority || 'MEDIUM').toUpperCase();
      const priority: HousekeepingTaskRecord['priority'] =
        rawPriority === 'CRITICAL' || rawPriority === 'HIGH' || rawPriority === 'LOW'
          ? rawPriority
          : 'MEDIUM';

      if (!zone || !title) {
        return res.status(400).json({ error: 'Zone and task title are required.' });
      }

      const id = makeDocId('hkt');
      const now = new Date().toISOString();
      const task: HousekeepingTaskRecord = {
        id,
        restaurantId,
        organisationId: req.organisationId!,
        ownerUid: req.user!.uid,
        outletId: getOutletId(req),
        recordKind: 'task',
        zone: zone.slice(0, 80),
        title: title.slice(0, 160),
        priority,
        slaMinutes,
        assignedTo: assignedTo.slice(0, 80),
        status: 'OPEN',
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(`${COL_HOUSEKEEPING}/${id}`, task, req.idToken!);
      await safeRecordAudit(req, restaurantId, {
        outletId: task.outletId,
        domain: 'facility_inspection',
        action: 'facility.inspection.hygiene_task_created',
        entityType: 'housekeeping_inspection',
        entityId: id,
        targetLabel: `${task.zone} — ${task.title}`,
        summary: `Logged hygiene SLA inspection task "${task.title}" in ${task.zone} (${task.priority}, ${task.slaMinutes}m SLA).`,
        changes: computeFieldChanges(null, task as unknown as Record<string, unknown>, [
          'zone',
          'title',
          'priority',
          'slaMinutes',
          'assignedTo',
          'status',
        ]),
      });

      res.status(201).json({ task });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to create housekeeping task.' });
    }
  }
);

complianceFacilitiesRouter.post(
  '/restaurants/:restaurantId/facilities/housekeeping/tasks/:taskId/complete',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const taskId = String(req.params.taskId || '').trim();
      if (!/^[a-zA-Z0-9_.+:\-]+$/.test(taskId)) {
        return res.status(400).json({ error: 'Invalid task identifier.' });
      }
      const existing = await getDoc<HousekeepingTaskRecord>(
        `${COL_HOUSEKEEPING}/${taskId}`,
        req.idToken!
      );
      if (
        !belongsToTenant(existing, req.user!.uid, req.organisationId!, restaurantId, getOutletId(req)) ||
        existing?.recordKind !== 'task'
      ) {
        return res.status(404).json({ error: 'Housekeeping task not found.' });
      }

      const now = new Date().toISOString();
      const updated: HousekeepingTaskRecord = {
        ...existing,
        status: 'COMPLETED',
        completedAt: now,
        updatedAt: now,
      };
      await setDoc(`${COL_HOUSEKEEPING}/${taskId}`, updated, req.idToken!);
      await safeRecordAudit(req, restaurantId, {
        outletId: updated.outletId,
        domain: 'facility_inspection',
        action: 'facility.inspection.hygiene_task_completed',
        entityType: 'housekeeping_inspection',
        entityId: taskId,
        targetLabel: `${updated.zone} — ${updated.title}`,
        summary: `Verified hygiene inspection task "${updated.title}" in ${updated.zone}.`,
        changes: [{ field: 'status', previousValue: existing.status, newValue: 'COMPLETED' }],
      });

      res.json({ task: updated });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to complete housekeeping task.' });
    }
  }
);

complianceFacilitiesRouter.post(
  '/restaurants/:restaurantId/facilities/housekeeping/checklists',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const rawType = String(req.body?.checklistType || 'OPENING').toUpperCase();
      const checklistType: 'OPENING' | 'CLOSING' = rawType === 'CLOSING' ? 'CLOSING' : 'OPENING';
      const date = String(req.body?.date || new Date().toISOString().slice(0, 10)).trim();
      if (!isValidIsoDate(date)) {
        return res.status(400).json({ error: 'Valid checklist date (YYYY-MM-DD) is required.' });
      }

      const customLabels = Array.isArray(req.body?.items)
        ? req.body.items
            .map((v: unknown) => String(v || '').trim())
            .filter(Boolean)
            .slice(0, 20)
        : [];
      const labels: string[] =
        customLabels.length > 0
          ? customLabels
          : checklistType === 'CLOSING'
            ? [...DEFAULT_CLOSING_CHECKLIST_ITEMS]
            : [...DEFAULT_OPENING_CHECKLIST_ITEMS];

      const id = `chk_${restaurantId}_${checklistType.toLowerCase()}_${date}`;
      const now = new Date().toISOString();
      const items: DailyChecklistItem[] = labels.map((label: string, idx: number) => ({
        id: `item_${idx + 1}`,
        label: label.slice(0, 180),
        done: false,
      }));
      const record: DailyChecklistRecord = {
        id,
        restaurantId,
        organisationId: req.organisationId!,
        ownerUid: req.user!.uid,
        outletId: getOutletId(req),
        recordKind: 'checklist',
        checklistType,
        date,
        items,
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(`${COL_HOUSEKEEPING}/${id}`, record, req.idToken!);
      await safeRecordAudit(req, restaurantId, {
        outletId: record.outletId,
        domain: 'facility_inspection',
        action: 'facility.inspection.checklist_created',
        entityType: 'daily_inspection_checklist',
        entityId: id,
        targetLabel: `${checklistType} Facility Checklist (${date})`,
        summary: `Initialized ${checklistType} facility inspection checklist for ${date} (${items.length} checkpoints).`,
      });

      res.status(201).json({ checklist: record });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to create daily checklist.' });
    }
  }
);

complianceFacilitiesRouter.post(
  '/restaurants/:restaurantId/facilities/housekeeping/checklists/:checklistId/toggle',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const checklistId = String(req.params.checklistId || '').trim();
      const itemId = String(req.body?.itemId || '').trim();
      if (!/^[a-zA-Z0-9_.+:\-]+$/.test(checklistId) || !itemId) {
        return res.status(400).json({ error: 'Valid checklistId and itemId are required.' });
      }
      const existing = await getDoc<DailyChecklistRecord>(
        `${COL_HOUSEKEEPING}/${checklistId}`,
        req.idToken!
      );
      if (
        !belongsToTenant(existing, req.user!.uid, req.organisationId!, restaurantId, getOutletId(req)) ||
        existing?.recordKind !== 'checklist'
      ) {
        return res.status(404).json({ error: 'Checklist not found.' });
      }

      const targetItem = (existing.items || []).find((i) => i.id === itemId);
      if (!targetItem) {
        return res.status(404).json({ error: 'Checklist item not found.' });
      }

      const now = new Date().toISOString();
      const nextDone = !targetItem.done;
      const updatedItems = (existing.items || []).map((item) =>
        item.id === itemId ? { ...item, done: nextDone } : item
      );
      const updated: DailyChecklistRecord = {
        ...existing,
        items: updatedItems,
        updatedAt: now,
      };
      await setDoc(`${COL_HOUSEKEEPING}/${checklistId}`, updated, req.idToken!);
      await safeRecordAudit(req, restaurantId, {
        outletId: updated.outletId,
        domain: 'facility_inspection',
        action: 'facility.inspection.checklist_item_toggled',
        entityType: 'daily_inspection_checklist',
        entityId: checklistId,
        targetLabel: `${existing.checklistType} Checklist (${existing.date})`,
        summary: `${nextDone ? 'Signed off' : 'Reopened'} inspection checkpoint: "${targetItem.label}".`,
        changes: [
          {
            field: targetItem.label.slice(0, 64),
            previousValue: targetItem.done,
            newValue: nextDone,
          },
        ],
      });

      res.json({ checklist: updated });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to update checklist item.' });
    }
  }
);

// ============================================================================
// 5. IMMUTABLE COMPLIANCE & INSPECTION AUDIT TRAIL + CSV/JSON EXPORT
// ============================================================================
complianceFacilitiesRouter.get(
  '/restaurants/:restaurantId/facilities/audit-trail',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const domain = parseDomainFilter(req.query.domain);
      const fromDate = req.query.from ? String(req.query.from).trim() : undefined;
      const toDate = req.query.to ? String(req.query.to).trim() : undefined;
      const search = req.query.search ? String(req.query.search).trim().slice(0, 120) : undefined;
      const action = req.query.action ? String(req.query.action).trim().slice(0, 100) : undefined;
      const limit = Math.min(250, Math.max(1, Math.round(Number(req.query.limit) || 100)));

      const result = await listComplianceAuditTrail({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: req.ownerUid || req.user!.uid,
        idToken: req.idToken,
        outletId: getOutletId(req),
        domain,
        action,
        fromDate,
        toDate,
        search,
        limit,
      });

      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load compliance audit trail.' });
    }
  }
);

complianceFacilitiesRouter.get(
  '/restaurants/:restaurantId/facilities/audit-trail/export',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const format = String(req.query.format || 'csv').trim().toLowerCase() === 'json' ? 'json' : 'csv';
      const domain = parseDomainFilter(req.query.domain);
      const fromDate = req.query.from ? String(req.query.from).trim() : undefined;
      const toDate = req.query.to ? String(req.query.to).trim() : undefined;
      const search = req.query.search ? String(req.query.search).trim().slice(0, 120) : undefined;
      const action = req.query.action ? String(req.query.action).trim().slice(0, 100) : undefined;

      const { entries } = await listComplianceAuditTrail({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: req.ownerUid || req.user!.uid,
        idToken: req.idToken,
        outletId: getOutletId(req),
        domain,
        action,
        fromDate,
        toDate,
        search,
        limit: 500,
      });

      const dateSlug = new Date().toISOString().slice(0, 10);
      const safeFileName = `compliance-audit-trail-r${restaurantId}-${dateSlug}.${format}`;

      if (format === 'json') {
        const { content, sha256 } = serializeComplianceAuditToJson({
          organisationId: req.organisationId!,
          restaurantId,
          exportedBy: req.user!.email || req.user!.uid,
          filters: {
            domain,
            from: fromDate || null,
            to: toDate || null,
            search: search || null,
            action: action || null,
          },
          entries,
        });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Audit-Sha256', sha256);
        return res.status(200).send(content);
      }

      const { content, sha256 } = serializeComplianceAuditToCsv(entries);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Audit-Sha256', sha256);
      return res.status(200).send(content);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to export compliance audit trail.' });
    }
  }
);

// ============================================================================
// 6. 30-DAY WARNING BADGE SUMMARY, RECURRING AUDIT CHECK & MANAGER ALERTS
// ============================================================================
complianceFacilitiesRouter.get(
  '/restaurants/:restaurantId/facilities/compliance-alerts',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const [allComplianceDocs, allEquipmentDocs] = await Promise.all([
        listTenantFacilitiesDocs<Record<string, any>>(COL_COMPLIANCE, req, restaurantId),
        listTenantFacilitiesDocs<EquipmentMaintenanceRecord>(COL_EQUIPMENT, req, restaurantId),
      ]);

      const licences = allComplianceDocs.filter(
        (d) => !d.recordKind || d.recordKind === 'licence'
      ) as ComplianceLicenceRecord[];
      const inspections = allComplianceDocs.filter(
        (d) => d.recordKind === 'inspection'
      ) as FacilityInspectionRecord[];
      let alerts = allComplianceDocs
        .filter((d) => d.recordKind === 'manager_alert')
        .sort((a, b) => Date.parse(b.createdAt || '0') - Date.parse(a.createdAt || '0')) as ComplianceManagerNotificationRecord[];

      let schedule = (allComplianceDocs.find(
        (d) => d.recordKind === 'audit_schedule'
      ) as ComplianceAuditScheduleRecord | undefined) ||
        buildDefaultAuditSchedule({
          restaurantId,
          organisationId: req.organisationId!,
          ownerUid: req.ownerUid || req.user!.uid,
          outletId: getOutletId(req),
        });

      // Auto-trigger recurring automated audit check if enabled and due
      let autoTriggeredRun = false;
      if (schedule.enabled && isAuditScheduleDue(schedule) && req.idToken) {
        const autoRes = await executeAutomatedComplianceAuditCheck({
          organisationId: req.organisationId!,
          restaurantId,
          ownerUid: req.ownerUid || req.user!.uid,
          actorUid: req.user!.uid,
          actorEmail: req.user!.email || null,
          actorRole: req.memberRole || 'owner',
          outletId: getOutletId(req),
          idToken: req.idToken,
          trigger: 'auto_due',
        }).catch(() => null);

        if (autoRes) {
          schedule = autoRes.schedule;
          autoTriggeredRun = true;
          if (autoRes.createdAlerts.length > 0) {
            alerts = [...autoRes.createdAlerts, ...alerts].sort(
              (a, b) => Date.parse(b.createdAt || '0') - Date.parse(a.createdAt || '0')
            );
          }
        }
      }

      if (req.idToken) {
        registerComplianceAuditContext({
          organisationId: req.organisationId!,
          restaurantId,
          ownerUid: req.ownerUid || req.user!.uid,
          actorUid: req.user!.uid,
          actorEmail: req.user!.email || null,
          outletId: getOutletId(req),
          idToken: req.idToken,
          nextRunAt: schedule.nextRunAt,
          enabled: schedule.enabled,
        });
      }

      const summary = evaluateUpcomingComplianceDeadlines({
        licences,
        inspections,
        equipment: allEquipmentDocs,
        leadWindowDays: schedule.leadWindowDays,
      });

      const recipients = req.idToken
        ? await resolveManagerRecipients({
            organisationId: req.organisationId!,
            ownerUid: req.ownerUid || req.user!.uid,
            ownerEmail: req.user!.email || null,
            notifyRoles: schedule.notifyRoles,
            idToken: req.idToken,
          })
        : [];

      const recentAlerts = alerts.slice(0, 40);
      const unreadAlertCount = recentAlerts.filter((a) => !a.acknowledged).length;

      res.json({
        summary,
        schedule,
        alerts: recentAlerts,
        unreadAlertCount,
        recipients,
        autoTriggeredRun,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load compliance alerts.' });
    }
  }
);

complianceFacilitiesRouter.put(
  '/restaurants/:restaurantId/facilities/audit-schedule',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const scheduleId = `sched_audit_${restaurantId}`;
      const { before: base, after: updated } = await mutateScopedComplianceSchedule({
        restaurantId, organisationId: req.organisationId!, ownerUid: req.ownerUid || req.user!.uid,
        outletId: getOutletId(req), idToken: req.idToken!,
      }, base => {
      const enabled =
        req.body?.enabled !== undefined ? Boolean(req.body.enabled) : base.enabled;
      const rawCadence = String(req.body?.cadence || base.cadence).toUpperCase();
      const cadence: AuditScheduleCadence =
        rawCadence === 'EVERY_12H' || rawCadence === 'WEEKLY' ? rawCadence : 'DAILY';
      const leadWindowDays = Math.max(
        7,
        Math.min(90, Math.round(Number(req.body?.leadWindowDays ?? base.leadWindowDays) || 30))
      );

      const allowedRoles = new Set(['owner', 'administrator', 'manager']);
      const rawRoles = Array.isArray(req.body?.notifyRoles)
        ? req.body.notifyRoles
            .map((r: unknown) => String(r || '').toLowerCase())
            .filter((r: string): r is 'owner' | 'administrator' | 'manager' => allowedRoles.has(r))
        : base.notifyRoles;
      const notifyRoles: Array<'owner' | 'administrator' | 'manager'> =
        rawRoles.length > 0 ? Array.from(new Set(rawRoles)) : ['owner', 'administrator', 'manager'];

      const now = new Date().toISOString();
      return {
        ...base,
        id: scheduleId,
        enabled,
        cadence,
        leadWindowDays,
        notifyRoles,
        nextRunAt: enabled ? computeNextScheduledRunIso(cadence, base.lastRunAt || now) : null,
        updatedAt: now,
      };

      });
      const { enabled, cadence, leadWindowDays, notifyRoles } = updated;

      if (req.idToken) {
        registerComplianceAuditContext({
          organisationId: req.organisationId!,
          restaurantId,
          ownerUid: req.ownerUid || req.user!.uid,
          actorUid: req.user!.uid,
          actorEmail: req.user!.email || null,
          outletId: updated.outletId,
          idToken: req.idToken,
          nextRunAt: updated.nextRunAt,
          enabled: updated.enabled,
        });
      }

      await safeRecordAudit(req, restaurantId, {
        outletId: updated.outletId,
        domain: 'facility_inspection',
        action: 'compliance.audit_schedule.updated',
        entityType: 'facility_inspection',
        entityId: scheduleId,
        targetLabel: `Recurring Compliance Audit Schedule (${cadence})`,
        summary: `Updated automated compliance audit schedule: ${enabled ? 'Enabled' : 'Paused'}, cadence ${cadence}, ${leadWindowDays}-day warning window, notifying ${notifyRoles.join(', ')}.`,
        changes: computeFieldChanges(
          base as unknown as Record<string, unknown>,
          updated as unknown as Record<string, unknown>,
          ['enabled', 'cadence', 'leadWindowDays']
        ),
      });

      res.json({ schedule: updated });
    } catch (err: any) {
      res.status(err instanceof PbosPersistenceError ? err.statusCode : 500).json({ error: err?.message || 'Failed to update audit schedule.' });
    }
  }
);

complianceFacilitiesRouter.post(
  '/restaurants/:restaurantId/facilities/audit-schedule/run',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const result = await executeAutomatedComplianceAuditCheck({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: req.ownerUid || req.user!.uid,
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || null,
        actorRole: req.memberRole || 'owner',
        outletId: getOutletId(req),
        idToken: req.idToken!,
        trigger: 'manual',
        forceNotify: Boolean(req.body?.forceNotify),
      });

      registerComplianceAuditContext({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: req.ownerUid || req.user!.uid,
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || null,
        outletId: getOutletId(req),
        idToken: req.idToken!,
        nextRunAt: result.schedule.nextRunAt,
        enabled: result.schedule.enabled,
      });

      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to run compliance audit check.' });
    }
  }
);

complianceFacilitiesRouter.post(
  '/restaurants/:restaurantId/facilities/notifications/:alertId/acknowledge',
  requireAuth,
  requireRestaurantTenant,
  requireRole(['owner', 'administrator', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const alertId = String(req.params.alertId || '').trim();
      if (!/^[a-zA-Z0-9_.+:\-]+$/.test(alertId)) {
        return res.status(400).json({ error: 'Invalid alert identifier.' });
      }
      const existing = await getDoc<ComplianceManagerNotificationRecord>(
        `${COL_COMPLIANCE}/${alertId}`,
        req.idToken!
      );
      if (
        !belongsToTenant(existing, req.user!.uid, req.organisationId!, restaurantId, getOutletId(req)) ||
        existing?.recordKind !== 'manager_alert'
      ) {
        return res.status(404).json({ error: 'Compliance alert not found.' });
      }

      const now = new Date().toISOString();
      const updated: ComplianceManagerNotificationRecord = {
        ...existing,
        acknowledged: true,
        acknowledgedBy: req.user!.email || req.user!.uid,
        acknowledgedAt: now,
        updatedAt: now,
      };
      await setDoc(`${COL_COMPLIANCE}/${alertId}`, updated, req.idToken!);

      await safeRecordAudit(req, restaurantId, {
        outletId: updated.outletId,
        domain: 'facility_inspection',
        action: 'facility.inspection.deadline_alert_acknowledged',
        entityType: 'facility_inspection',
        entityId: alertId,
        targetLabel: updated.title,
        summary: `Manager ${updated.acknowledgedBy} acknowledged compliance deadline alert "${updated.title}".`,
      });

      res.json({ alert: updated });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to acknowledge alert.' });
    }
  }
);
