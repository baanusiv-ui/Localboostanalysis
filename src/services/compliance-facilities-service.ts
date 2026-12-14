export type ComplianceLicenceStatus = 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED';

export type ComplianceAlertTier =
  | 'EXPIRED'
  | 'URGENT_1D'
  | 'URGENT_3D'
  | 'URGENT_7D'
  | 'WARN_15D'
  | 'WARN_30D'
  | 'NOTICE_60D'
  | 'NOTICE_90D'
  | 'COMPLIANT';

export interface ComplianceLicenceRecord {
  id: string;
  restaurantId: number;
  organisationId: number;
  ownerUid: string;
  outletId: string;
  name: string;
  licenceNumber: string;
  authority: string;
  expiryDate: string; // YYYY-MM-DD
  renewalFeePaise: number;
  notes?: string;
  status: ComplianceLicenceStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ComplianceEvaluation {
  licenceId: string;
  daysRemaining: number;
  computedStatus: ComplianceLicenceStatus;
  alertTier: ComplianceAlertTier;
  alertLabel: string;
}

export interface CctvCameraRecord {
  id: string;
  restaurantId: number;
  organisationId: number;
  ownerUid: string;
  outletId: string;
  name: string;
  zone: string;
  protocol: string;
  gatewayStatus: 'REQUIRES_LOCAL_GATEWAY' | 'ONLINE' | 'OFFLINE';
  privacyExcluded: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EnergyDeviceRecord {
  id: string;
  restaurantId: number;
  organisationId: number;
  ownerUid: string;
  outletId: string;
  name: string;
  equipmentType: string;
  voltage: number;
  powerFactor: number;
  watts: number;
  dailyKwh: number;
  baselineKwh: number;
  status: 'NORMAL' | 'ANOMALY' | 'OFFLINE';
  isProtectedFromCutoff: boolean;
  hardwareConnected: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EquipmentMaintenanceRecord {
  id: string;
  restaurantId: number;
  organisationId: number;
  ownerUid: string;
  outletId: string;
  equipmentName: string;
  taskType: string;
  nextDueAt: string; // YYYY-MM-DD
  frequencyDays: number;
  technician: string;
  isProtectedEquipment: boolean;
  status: 'SCHEDULED' | 'DUE' | 'OVERDUE' | 'COMPLETED';
  completionNotes?: string;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface HousekeepingTaskRecord {
  id: string;
  restaurantId: number;
  organisationId: number;
  ownerUid: string;
  outletId: string;
  recordKind: 'task';
  zone: string;
  title: string;
  priority: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  slaMinutes: number;
  assignedTo: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED';
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DailyChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export interface DailyChecklistRecord {
  id: string;
  restaurantId: number;
  organisationId: number;
  ownerUid: string;
  outletId: string;
  recordKind: 'checklist';
  checklistType: 'OPENING' | 'CLOSING';
  date: string; // YYYY-MM-DD
  items: DailyChecklistItem[];
  createdAt: string;
  updatedAt: string;
}

export type FacilityInspectionType =
  | 'FSSAI_HYGIENE'
  | 'FIRE_SAFETY'
  | 'MUNICIPAL_TRADE'
  | 'EQUIPMENT_SAFETY'
  | 'INTERNAL_SANITATION';

export type FacilityInspectionResult =
  | 'PASS'
  | 'PASS_WITH_OBSERVATIONS'
  | 'ACTION_REQUIRED'
  | 'FAIL';

export interface FacilityInspectionRecord {
  id: string;
  restaurantId: number;
  organisationId: number;
  ownerUid: string;
  outletId: string;
  recordKind: 'inspection';
  inspectionType: FacilityInspectionType;
  title: string;
  inspectorName: string;
  authority: string;
  inspectedAt: string; // YYYY-MM-DD
  nextDueDate?: string; // YYYY-MM-DD
  score?: number; // 0-100
  result: FacilityInspectionResult;
  findings?: string;
  correctiveAction?: string;
  createdAt: string;
  updatedAt: string;
}

export const FACILITY_INSPECTION_TYPES: ReadonlyArray<{
  id: FacilityInspectionType;
  label: string;
  defaultAuthority: string;
}> = [
  { id: 'FSSAI_HYGIENE', label: 'FSSAI Food Safety & Hygiene Inspection', defaultAuthority: 'FSSAI Tamil Nadu' },
  { id: 'FIRE_SAFETY', label: 'Fire & Rescue Safety Audit', defaultAuthority: 'TN Fire & Rescue Services' },
  { id: 'MUNICIPAL_TRADE', label: 'Municipal / Panchayat Trade Inspection', defaultAuthority: 'Local Body Inspector' },
  { id: 'EQUIPMENT_SAFETY', label: 'Kitchen & Cold-Chain Equipment Inspection', defaultAuthority: 'Internal Facilities Lead' },
  { id: 'INTERNAL_SANITATION', label: 'Internal Hygiene & Restroom Sanitation Audit', defaultAuthority: 'Outlet Manager' },
];

export const STATUTORY_LICENCE_PRESETS = [
  { name: 'FSSAI Food Business Licence', authority: 'FSSAI Tamil Nadu', defaultFeeInr: 2000 },
  { name: 'GSTIN Registration Certificate', authority: 'CBIC / GST Council', defaultFeeInr: 0 },
  { name: 'TN Shops & Establishments Registration', authority: 'Labour Dept, Govt of TN', defaultFeeInr: 500 },
  { name: 'Fire & Rescue Safety NOC', authority: 'TN Fire & Rescue Services', defaultFeeInr: 1500 },
  { name: 'Panchayat / Municipal Trade Licence', authority: 'Local Body · Valayapatty', defaultFeeInr: 2500 },
  { name: 'Legal Metrology Weighing Scale Stamping', authority: 'TN Labour & Weights Dept', defaultFeeInr: 800 },
] as const;

const PROTECTED_EQUIPMENT_PATTERN = /\b(freezer|chiller|fridge|refrigerator|coffee|brewer|espresso|fryer|pos|billing|nvr|cctv|ups|inverter|cold\s*storage)\b/i;

const RESTRICTED_CAMERA_ZONE_PATTERN = /\b(restroom|toilet|washroom|bathroom|break\s*room|changing\s*room|locker)\b/i;

export function isProtectedCriticalEquipment(nameOrType: string): boolean {
  return PROTECTED_EQUIPMENT_PATTERN.test(String(nameOrType || ''));
}

export function isPrivacyExcludedCameraZone(zoneOrName: string): boolean {
  return RESTRICTED_CAMERA_ZONE_PATTERN.test(String(zoneOrName || ''));
}

/**
 * Deterministic India & Tamil Nadu statutory licence countdown evaluator
 * (90/60/30/15/7/3/1-day automated countdown alerts).
 */
export function evaluateComplianceLicence(
  licence: Pick<ComplianceLicenceRecord, 'id' | 'expiryDate'>,
  referenceDateIso: string = new Date().toISOString()
): ComplianceEvaluation {
  const refDayMs = Date.parse(`${referenceDateIso.slice(0, 10)}T00:00:00Z`);
  const expDayMs = Date.parse(`${String(licence.expiryDate || '').slice(0, 10)}T00:00:00Z`);

  if (Number.isNaN(expDayMs)) {
    return {
      licenceId: licence.id,
      daysRemaining: 0,
      computedStatus: 'EXPIRING_SOON',
      alertTier: 'WARN_30D',
      alertLabel: 'Invalid Expiry Date',
    };
  }

  const daysRemaining = Math.round((expDayMs - refDayMs) / (1000 * 60 * 60 * 24));
  let computedStatus: ComplianceLicenceStatus = 'ACTIVE';
  let alertTier: ComplianceAlertTier = 'COMPLIANT';
  let alertLabel = `${daysRemaining}d remaining`;

  if (daysRemaining <= 0) {
    computedStatus = 'EXPIRED';
    alertTier = 'EXPIRED';
    alertLabel = daysRemaining === 0 ? 'Expires Today' : `Expired ${Math.abs(daysRemaining)}d ago`;
  } else if (daysRemaining <= 1) {
    computedStatus = 'EXPIRING_SOON';
    alertTier = 'URGENT_1D';
    alertLabel = '1-Day Urgent Alert';
  } else if (daysRemaining <= 3) {
    computedStatus = 'EXPIRING_SOON';
    alertTier = 'URGENT_3D';
    alertLabel = `${daysRemaining}d Critical Renewal`;
  } else if (daysRemaining <= 7) {
    computedStatus = 'EXPIRING_SOON';
    alertTier = 'URGENT_7D';
    alertLabel = `7-Day Alert (${daysRemaining}d left)`;
  } else if (daysRemaining <= 15) {
    computedStatus = 'EXPIRING_SOON';
    alertTier = 'WARN_15D';
    alertLabel = `15-Day Alert (${daysRemaining}d left)`;
  } else if (daysRemaining <= 30) {
    computedStatus = 'EXPIRING_SOON';
    alertTier = 'WARN_30D';
    alertLabel = `30-Day Renewal Window (${daysRemaining}d)`;
  } else if (daysRemaining <= 60) {
    computedStatus = 'ACTIVE';
    alertTier = 'NOTICE_60D';
    alertLabel = `60-Day Notice (${daysRemaining}d)`;
  } else if (daysRemaining <= 90) {
    computedStatus = 'ACTIVE';
    alertTier = 'NOTICE_90D';
    alertLabel = `90-Day Notice (${daysRemaining}d)`;
  }

  return {
    licenceId: licence.id,
    daysRemaining,
    computedStatus,
    alertTier,
    alertLabel,
  };
}

export function computeNextRenewalExpiry(currentExpiryDate: string, years = 1): string {
  const base = Date.parse(`${String(currentExpiryDate || '').slice(0, 10)}T00:00:00Z`);
  const anchor = !Number.isNaN(base) && base > Date.now() ? new Date(base) : new Date();
  anchor.setUTCFullYear(anchor.getUTCFullYear() + Math.max(1, Math.min(10, Math.round(years))));
  return anchor.toISOString().slice(0, 10);
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed);
}

export function evaluateMaintenanceStatus(
  record: Pick<EquipmentMaintenanceRecord, 'nextDueAt' | 'status'>,
  referenceDateIso: string = new Date().toISOString()
): EquipmentMaintenanceRecord['status'] {
  if (record.status === 'COMPLETED') return 'COMPLETED';
  const refDayMs = Date.parse(`${referenceDateIso.slice(0, 10)}T00:00:00Z`);
  const dueDayMs = Date.parse(`${String(record.nextDueAt || '').slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(dueDayMs)) return record.status;
  const days = Math.round((dueDayMs - refDayMs) / (1000 * 60 * 60 * 24));
  if (days < 0) return 'OVERDUE';
  if (days <= 3) return 'DUE';
  return 'SCHEDULED';
}

export const DEFAULT_OPENING_CHECKLIST_ITEMS: readonly string[] = [
  'Verify FSSAI licence display and daily hygiene sign-off',
  'Inspect coffee decoction brewer temperature & milk chiller temp',
  'Sanitize front counter, dining tables, and customer handwash area',
  'Confirm POS terminal, UPS battery health, and NVR gateway status',
];

export const DEFAULT_CLOSING_CHECKLIST_ITEMS: readonly string[] = [
  'Deep-clean brewing vessels, filter cylinders, and preparation counters',
  'Verify freezers and chillers remain on protected power circuits',
  'Complete restroom QR sanitation log (zero restroom cameras)',
  'Log final EB meter reading and turn off non-critical lighting/signage',
];

/** Require an explicit matching owner, organisation, restaurant and outlet. Legacy
 * records lacking scope must be reviewed, never inferred to belong to a tenant. */
export function belongsToFacilitiesScope(
  doc: { ownerUid?: unknown; organisationId?: unknown; restaurantId?: unknown; outletId?: unknown } | null | undefined,
  ownerUid: string, organisationId: number, restaurantId: number, outletId: string
): boolean {
  return Boolean(doc && ownerUid && Number.isInteger(organisationId) && organisationId > 0 &&
    Number.isInteger(restaurantId) && restaurantId > 0 && outletId &&
    doc.ownerUid === ownerUid && doc.organisationId === organisationId &&
    doc.restaurantId === restaurantId && doc.outletId === outletId);
}
