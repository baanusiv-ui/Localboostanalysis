import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getFacilitiesWorkspace,
  upsertFacilitiesEquipment,
  isLegacyFacilitiesRecord,
  recordEbReading,
  upsertSmartPlug,
  upsertCctvCamera,
  recordGasWaterUtility,
  upsertComplianceLicence,
} from '../src/services/pbos-facilities-service.ts';
import { hasPbosPermission, canAccessPbosSection } from '../src/lib/pbos-rbac.ts';

const ORG_ID = 9001;
const OUTLET_ID = 'valayapatty-main';
const OTHER_OUTLET_ID = 'other-outlet-2';

test('1. Equipment register persists, reloads, updates with audit trail, and isolates outlets', async () => {
  const created = await upsertFacilitiesEquipment({
    organisationId: ORG_ID,
    outletId: OUTLET_ID,
    name: 'Filter Coffee Brewer',
    category: 'Coffee Brewer',
    brand: 'Kaapi',
    model: 'KB-200',
    serialNumber: 'SN-1001',
    qrCodeId: 'QR-1001',
    maintenanceScheduleDays: 30,
    repairExpensePaise: 0,
    downtimeHours: 0,
    condition: 'good',
    updatedBy: 'owner@paanagam.in',
  });
  assert.ok(created.id.startsWith('eq_'));

  const updated = await upsertFacilitiesEquipment({
    ...created,
    condition: 'attention',
    repairExpensePaise: 45000,
    updatedBy: 'owner@paanagam.in',
  });
  assert.equal(updated.id, created.id);
  assert.equal(updated.condition, 'attention');

  const ws = await getFacilitiesWorkspace(ORG_ID, OUTLET_ID);
  assert.ok(ws.equipment.some((e) => e.id === created.id && e.repairExpensePaise === 45000));

  const otherWs = await getFacilitiesWorkspace(ORG_ID, OTHER_OUTLET_ID);
  assert.equal(otherWs.equipment.length, 0);
});

test('2. EB electricity calculates kWh, estimated bill, and period-allocated daily cost', async () => {
  const eb = await recordEbReading({
    organisationId: ORG_ID,
    outletId: OUTLET_ID,
    meterNumber: 'EB-01',
    readingDate: '2026-12-01',
    previousReadingKwh: 1000,
    currentReadingKwh: 1250,
    tariffPaisePerKwh: 800,
    fixedChargePaise: 15000,
    periodStart: '2026-11-01',
    periodEnd: '2026-11-30',
    paymentStatus: 'pending',
    updatedBy: 'owner@paanagam.in',
  });
  assert.equal(eb.kwhConsumed, 250);
  assert.equal(eb.estimatedBillPaise, 215000);
  assert.equal(eb.allocatedDailyPaise, Math.round(215000 / 30));

  await assert.rejects(
    () =>
      recordEbReading({
        organisationId: ORG_ID,
        outletId: OUTLET_ID,
        meterNumber: 'EB-01',
        readingDate: '2026-12-01',
        previousReadingKwh: 1250,
        currentReadingKwh: 1200,
        tariffPaisePerKwh: 800,
        fixedChargePaise: 0,
        periodStart: '2026-12-01',
        periodEnd: '2026-12-01',
        paymentStatus: 'pending',
        updatedBy: 'owner@paanagam.in',
      }),
    /less than previous/
  );
});

test('3. Smart plug protects critical equipment from cutoff and CCTV disables facial recognition', async () => {
  const plug = await upsertSmartPlug({
    organisationId: ORG_ID,
    outletId: OUTLET_ID,
    deviceName: 'Main Deep Freezer',
    equipmentCategory: 'Freezer',
    status: 'unverified',
    monitoringOnly: false,
    updatedBy: 'owner@paanagam.in',
  });
  assert.equal(plug.criticalCutoffProtected, true);
  assert.equal(plug.monitoringOnly, true);

  const cam = await upsertCctvCamera({
    organisationId: ORG_ID,
    outletId: OUTLET_ID,
    cameraName: 'Counter Cam 1',
    location: 'Billing Counter',
    gatewayStatus: 'unverified',
    aggregateFootfallCount: 0,
    bookmarks: [],
    updatedBy: 'owner@paanagam.in',
  });
  assert.equal(cam.facialRecognitionEnabled, false);
});

test('4. LPG cylinder calculates weight-based consumption, cost/kg, refill alert, and compliance persists', async () => {
  const lpg = await recordGasWaterUtility({
    organisationId: ORG_ID,
    outletId: OUTLET_ID,
    utilityType: 'lpg_cylinder',
    label: 'Commercial 19kg',
    tareWeightKg: 18.5,
    netWeightKg: 19,
    currentWeightKg: 21.5,
    pricePaise: 190000,
    recordedDate: '2026-12-01',
    updatedBy: 'owner@paanagam.in',
  });
  assert.equal(lpg.remainingKg, 3);
  assert.equal(lpg.kgConsumed, 16);
  assert.equal(lpg.costPerKgPaise, 10000);
  assert.equal(lpg.refillAlert, true);

  const lic = await upsertComplianceLicence({
    organisationId: ORG_ID,
    outletId: OUTLET_ID,
    licenceType: 'FSSAI',
    registrationNumber: '12426001000123',
    applicable: true,
    issueDate: '2026-01-01',
    expiryDate: '2027-01-01',
    renewalStatus: 'valid',
    responsiblePerson: 'Owner',
    updatedBy: 'owner@paanagam.in',
  });
  assert.equal(lic.registrationNumber, '12426001000123');
});

test('5. Owner-only RBAC denies managers and cashiers Intelligence, Finance, Marketing, Website, SEO, and Settings', () => {
  for (const role of ['manager', 'cashier'] as const) {
    assert.equal(hasPbosPermission(role, 'executive_dashboard:read'), false);
    assert.equal(hasPbosPermission(role, 'finance:read'), false);
    assert.equal(hasPbosPermission(role, 'marketing:manage'), false);
    assert.equal(hasPbosPermission(role, 'website:manage'), false);
    assert.equal(hasPbosPermission(role, 'seo_geo:manage'), false);
    assert.equal(hasPbosPermission(role, 'settings:read'), false);
    assert.equal(canAccessPbosSection(role, 'facilities_utilities'), false);
  }
  assert.equal(canAccessPbosSection('owner', 'facilities_utilities'), true);
  assert.equal(canAccessPbosSection('owner', 'executive_dashboard'), true);
  for (const role of ['cashier', 'operator'] as const) {
    assert.equal(hasPbosPermission(role, 'billing:refund'), false);
    assert.equal(hasPbosPermission(role, 'pos:petty_expense_approve'), false);
  }
  for (const role of ['owner', 'manager', 'accountant'] as const) {
    assert.equal(hasPbosPermission(role, 'billing:refund'), true);
    assert.equal(hasPbosPermission(role, 'pos:petty_expense_approve'), true);
  }
});

test('6. Cross-organisation and cross-outlet record overwrites are transactionally denied', async () => {
  const eq = await upsertFacilitiesEquipment({
    organisationId: ORG_ID,
    outletId: OUTLET_ID,
    name: 'Protected Grinder',
    category: 'Grinder',
    brand: 'Mahlkonig',
    model: 'EK43',
    serialNumber: 'SN-GR-1',
    qrCodeId: 'QR-GR-1',
    maintenanceScheduleDays: 30,
    repairExpensePaise: 0,
    downtimeHours: 0,
    condition: 'good',
    updatedBy: 'owner@paanagam.in',
  });

  await assert.rejects(
    () =>
      upsertFacilitiesEquipment({
        ...eq,
        organisationId: ORG_ID + 1,
      }),
    /CROSS_TENANT_OVERWRITE_DENIED/
  );

  await assert.rejects(
    () =>
      upsertFacilitiesEquipment({
        ...eq,
        outletId: OTHER_OUTLET_ID,
      }),
    /CROSS_TENANT_OVERWRITE_DENIED/
  );
});

test('shared facilities collections distinguish legacy registers from maintenance and compliance records', () => {
  assert.equal(isLegacyFacilitiesRecord('pbosFacilitiesEquipment',{id:'a',name:'Brewer',category:'Coffee',condition:'good'}),true);
  assert.equal(isLegacyFacilitiesRecord('pbosFacilitiesEquipment',{id:'b',equipmentName:'Brewer',taskType:'Inspection',nextDueAt:'2026-12-27'}),false);
  assert.equal(isLegacyFacilitiesRecord('pbosFacilitiesEbReadings',{id:'a',meterNumber:'EB-1',readingDate:'2026-12-11',kwhConsumed:0,estimatedBillPaise:0,allocatedDailyPaise:0}),true);
  assert.equal(isLegacyFacilitiesRecord('pbosFacilitiesEbReadings',{id:'b',name:'Brewer',dailyKwh:1}),false);
  assert.equal(isLegacyFacilitiesRecord('pbosFacilitiesGasWater',{id:'a',utilityType:'water',label:'Water',recordedDate:'2026-12-11',pricePaise:0}),true);
  assert.equal(isLegacyFacilitiesRecord('pbosFacilitiesGasWater',{id:'b',recordKind:'checklist',title:'Hygiene'}),false);
  assert.equal(isLegacyFacilitiesRecord('pbosFacilitiesCompliance',{id:'a',licenceType:'FSSAI',registrationNumber:'fixture',expiryDate:'2027-01-01'}),true);
  assert.equal(isLegacyFacilitiesRecord('pbosFacilitiesCompliance',{id:'b',name:'FSSAI',licenceNumber:'fixture',expiryDate:'2027-01-01'}),false);
  assert.equal(isLegacyFacilitiesRecord('pbosFacilitiesCctv',{id:'a',cameraName:'Entry',location:'Entrance',gatewayStatus:'unverified'}),true);
  assert.equal(isLegacyFacilitiesRecord('pbosFacilitiesCctv',{id:'b',name:'Entry',zone:'Entrance',gatewayStatus:'REQUIRES_LOCAL_GATEWAY'}),false);
});
