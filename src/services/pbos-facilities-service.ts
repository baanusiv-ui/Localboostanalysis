import { resolvePbosPersistenceAdapter } from './pbos-firestore-store';

export interface FacilitiesEquipmentRecord {
  id: string;
  organisationId: number;
  outletId: string;
  name: string;
  category: string;
  brand: string;
  model: string;
  serialNumber: string;
  qrCodeId: string;
  fixedAssetId?: string;
  warrantyExpiry?: string;
  amcExpiry?: string;
  ratedWatts?: number;
  maintenanceScheduleDays: number;
  lastMaintenanceDate?: string;
  repairExpensePaise: number;
  downtimeHours: number;
  condition: 'good' | 'attention' | 'repair_needed';
  updatedAt: string;
  updatedBy: string;
}

export interface FacilitiesEbReadingRecord {
  id: string;
  organisationId: number;
  outletId: string;
  meterNumber: string;
  readingDate: string;
  previousReadingKwh: number;
  currentReadingKwh: number;
  kwhConsumed: number;
  tariffPaisePerKwh: number;
  fixedChargePaise: number;
  estimatedBillPaise: number;
  actualBillPaise?: number;
  periodStart: string;
  periodEnd: string;
  allocatedDailyPaise: number;
  paymentStatus: 'pending' | 'paid';
  updatedAt: string;
  updatedBy: string;
}

export interface FacilitiesSmartPlugRecord {
  id: string;
  organisationId: number;
  outletId: string;
  deviceName: string;
  equipmentCategory: string;
  criticalCutoffProtected: boolean;
  monitoringOnly: boolean;
  status: 'unverified' | 'online' | 'offline';
  voltage?: number;
  currentAmps?: number;
  watts?: number;
  kwhTotal?: number;
  lastReadingAt?: string;
  updatedAt: string;
  updatedBy: string;
}

export interface FacilitiesCctvRecord {
  id: string;
  organisationId: number;
  outletId: string;
  cameraName: string;
  location: string;
  gatewayStatus: 'unverified' | 'connected' | 'disconnected';
  facialRecognitionEnabled: false;
  lastHeartbeatAt?: string;
  aggregateFootfallCount: number;
  bookmarks: Array<{
    billId: string;
    timestamp: string;
    eventType: 'sale' | 'refund' | 'incident';
    gatewayAcknowledged: boolean;
  }>;
  updatedAt: string;
  updatedBy: string;
}

export interface FacilitiesGasWaterRecord {
  id: string;
  organisationId: number;
  outletId: string;
  utilityType: 'lpg_cylinder' | 'water' | 'purifier_filter' | 'internet' | 'other';
  label: string;
  tareWeightKg?: number;
  netWeightKg?: number;
  currentWeightKg?: number;
  kgConsumed?: number;
  remainingKg?: number;
  pricePaise: number;
  costPerKgPaise?: number;
  refillAlert: boolean;
  recordedDate: string;
  updatedAt: string;
  updatedBy: string;
}

export interface FacilitiesComplianceRecord {
  id: string;
  organisationId: number;
  outletId: string;
  licenceType: string;
  registrationNumber: string;
  applicable: boolean;
  issueDate: string;
  expiryDate: string;
  renewalStatus: 'valid' | 'expiring_soon' | 'expired' | 'unverified';
  evidenceUrl?: string;
  responsiblePerson: string;
  updatedAt: string;
  updatedBy: string;
}

export interface FacilitiesWorkspaceSnapshot {
  equipment: FacilitiesEquipmentRecord[];
  ebReadings: FacilitiesEbReadingRecord[];
  smartPlugs: FacilitiesSmartPlugRecord[];
  cctv: FacilitiesCctvRecord[];
  gasWater: FacilitiesGasWaterRecord[];
  compliance: FacilitiesComplianceRecord[];
}

const CRITICAL_EQUIPMENT_KEYWORDS = [
  'freezer',
  'refrigerator',
  'fridge',
  'brewer',
  'coffee',
  'fryer',
  'pos',
  'nvr',
  'ups',
  'router',
  'network',
];

export function isCriticalEquipmentCategory(categoryOrName: string): boolean {
  const lower = String(categoryOrName || '').toLowerCase();
  return CRITICAL_EQUIPMENT_KEYWORDS.some((kw) => lower.includes(kw));
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Shared physical collections also contain compliance-mode records. Never cast those
 * records into the older equipment/utility schema or silently overwrite them. */
export function isLegacyFacilitiesRecord(collection: string, value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const d = value as Record<string, unknown>;
  const str = (key: string) => typeof d[key] === 'string' && String(d[key]).length > 0;
  const num = (key: string) => typeof d[key] === 'number' && Number.isFinite(d[key]);
  if (!str('id') || d.recordKind) return false;
  switch (collection) {
    case 'pbosFacilitiesEquipment': return str('name') && str('category') && str('condition');
    case 'pbosFacilitiesEbReadings': return str('meterNumber') && str('readingDate') && num('kwhConsumed') && num('estimatedBillPaise') && num('allocatedDailyPaise');
    case 'pbosFacilitiesSmartPlugs': return str('deviceName') && str('equipmentCategory') && str('status');
    case 'pbosFacilitiesCctv': return str('cameraName') && str('location') && str('gatewayStatus');
    case 'pbosFacilitiesGasWater': return str('utilityType') && str('label') && str('recordedDate') && num('pricePaise');
    case 'pbosFacilitiesCompliance': return str('licenceType') && str('registrationNumber') && str('expiryDate');
    default: return false;
  }
}

async function listCollection<T extends { organisationId: number; outletId: string }>(
  collection: string,
  organisationId: number,
  outletId: string,
  idToken?: string
): Promise<T[]> {
  const docs = await resolvePbosPersistenceAdapter(idToken).queryDocs<T>(collection, { field: 'organisationId', value: organisationId });
  return docs.map((d) => d.data).filter((d) =>
    d.organisationId === organisationId && d.outletId === outletId &&
    isLegacyFacilitiesRecord(collection, d));

}

async function saveTenantScopedRecord<T extends { id: string; organisationId: number; outletId: string }>(
  collection: string,
  record: T,
  idToken?: string,
  createOnly = false
): Promise<T> {
  const adapter = resolvePbosPersistenceAdapter(idToken);
  await adapter.runTransaction(async (tx) => {
    if (createOnly) {
      tx.create(collection, record.id, record);
      return;
    }
    const existing = await tx.get<T>(collection, record.id);
    if (existing) {
      if (existing.organisationId !== record.organisationId || existing.outletId !== record.outletId || !isLegacyFacilitiesRecord(collection, existing)) {
        throw new Error('CROSS_TENANT_OVERWRITE_DENIED: Record belongs to a different organisation or outlet');
      }
    }
    tx.set(collection, record.id, record);
  });
  return record;
}

export async function getFacilitiesWorkspace(
  organisationId: number,
  outletId: string,
  idToken?: string
): Promise<FacilitiesWorkspaceSnapshot> {
  const [equipment, ebReadings, smartPlugs, cctv, gasWater, compliance] = await Promise.all([
    listCollection<FacilitiesEquipmentRecord>('pbosFacilitiesEquipment', organisationId, outletId, idToken),
    listCollection<FacilitiesEbReadingRecord>('pbosFacilitiesEbReadings', organisationId, outletId, idToken),
    listCollection<FacilitiesSmartPlugRecord>('pbosFacilitiesSmartPlugs', organisationId, outletId, idToken),
    listCollection<FacilitiesCctvRecord>('pbosFacilitiesCctv', organisationId, outletId, idToken),
    listCollection<FacilitiesGasWaterRecord>('pbosFacilitiesGasWater', organisationId, outletId, idToken),
    listCollection<FacilitiesComplianceRecord>('pbosFacilitiesCompliance', organisationId, outletId, idToken),
  ]);
  return { equipment, ebReadings, smartPlugs, cctv, gasWater, compliance };
}

export async function upsertFacilitiesEquipment(
  input: Omit<FacilitiesEquipmentRecord, 'id' | 'updatedAt'> & { id?: string },
  idToken?: string
): Promise<FacilitiesEquipmentRecord> {
  const id = input.id || makeId('eq');
  const record: FacilitiesEquipmentRecord = {
    ...input,
    id,
    updatedAt: new Date().toISOString(),
  };
  await saveTenantScopedRecord('pbosFacilitiesEquipment', record, idToken, !input.id);
  return record;
}

export async function recordEbReading(
  input: Omit<
    FacilitiesEbReadingRecord,
    'id' | 'kwhConsumed' | 'estimatedBillPaise' | 'allocatedDailyPaise' | 'updatedAt'
  > & { id?: string },
  idToken?: string
): Promise<FacilitiesEbReadingRecord> {
  if (input.currentReadingKwh < input.previousReadingKwh) {
    throw new Error('Current meter reading cannot be less than previous reading');
  }
  const kwhConsumed = Number((input.currentReadingKwh - input.previousReadingKwh).toFixed(2));
  const estimatedBillPaise = Math.round(kwhConsumed * input.tariffPaisePerKwh + input.fixedChargePaise);
  const startMs = Date.parse(input.periodStart);
  const endMs = Date.parse(input.periodEnd);
  const days = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs
    ? Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1)
    : 30;
  const totalPaise = input.actualBillPaise ?? estimatedBillPaise;
  const allocatedDailyPaise = Math.round(totalPaise / days);

  const id = input.id || makeId('eb');
  const record: FacilitiesEbReadingRecord = {
    ...input,
    id,
    kwhConsumed,
    estimatedBillPaise,
    allocatedDailyPaise,
    updatedAt: new Date().toISOString(),
  };
  await saveTenantScopedRecord('pbosFacilitiesEbReadings', record, idToken, !input.id);
  return record;
}

export async function upsertSmartPlug(
  input: Omit<FacilitiesSmartPlugRecord, 'id' | 'criticalCutoffProtected' | 'monitoringOnly' | 'updatedAt'> & {
    id?: string;
    monitoringOnly?: boolean;
  },
  idToken?: string
): Promise<FacilitiesSmartPlugRecord> {
  const critical = isCriticalEquipmentCategory(`${input.deviceName} ${input.equipmentCategory}`);
  const id = input.id || makeId('plug');
  const record: FacilitiesSmartPlugRecord = {
    ...input,
    id,
    criticalCutoffProtected: critical,
    monitoringOnly: critical ? true : (input.monitoringOnly ?? true),
    updatedAt: new Date().toISOString(),
  };
  await saveTenantScopedRecord('pbosFacilitiesSmartPlugs', record, idToken, !input.id);
  return record;
}

export async function upsertCctvCamera(
  input: Omit<FacilitiesCctvRecord, 'id' | 'facialRecognitionEnabled' | 'updatedAt'> & { id?: string },
  idToken?: string
): Promise<FacilitiesCctvRecord> {
  const id = input.id || makeId('cam');
  const record: FacilitiesCctvRecord = {
    ...input,
    id,
    facialRecognitionEnabled: false,
    updatedAt: new Date().toISOString(),
  };
  await saveTenantScopedRecord('pbosFacilitiesCctv', record, idToken, !input.id);
  return record;
}

export async function recordGasWaterUtility(
  input: Omit<FacilitiesGasWaterRecord, 'id' | 'kgConsumed' | 'remainingKg' | 'costPerKgPaise' | 'refillAlert' | 'updatedAt'> & {
    id?: string;
  },
  idToken?: string
): Promise<FacilitiesGasWaterRecord> {
  let kgConsumed: number | undefined;
  let remainingKg: number | undefined;
  let costPerKgPaise: number | undefined;
  let refillAlert = false;

  if (input.utilityType === 'lpg_cylinder' && input.netWeightKg && input.netWeightKg > 0) {
    const tare = input.tareWeightKg ?? 0;
    const current = input.currentWeightKg ?? (tare + input.netWeightKg);
    remainingKg = Math.max(0, Number((current - tare).toFixed(2)));
    kgConsumed = Math.max(0, Number((input.netWeightKg - remainingKg).toFixed(2)));
    costPerKgPaise = Math.round(input.pricePaise / input.netWeightKg);
    refillAlert = remainingKg <= input.netWeightKg * 0.2;
  }

  const id = input.id || makeId('util');
  const record: FacilitiesGasWaterRecord = {
    ...input,
    id,
    kgConsumed,
    remainingKg,
    costPerKgPaise,
    refillAlert,
    updatedAt: new Date().toISOString(),
  };
  await saveTenantScopedRecord('pbosFacilitiesGasWater', record, idToken, !input.id);
  return record;
}

export async function upsertComplianceLicence(
  input: Omit<FacilitiesComplianceRecord, 'id' | 'updatedAt'> & { id?: string },
  idToken?: string
): Promise<FacilitiesComplianceRecord> {
  const id = input.id || makeId('lic');
  const record: FacilitiesComplianceRecord = {
    ...input,
    id,
    updatedAt: new Date().toISOString(),
  };
  await saveTenantScopedRecord('pbosFacilitiesCompliance', record, idToken, !input.id);
  return record;
}
