import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildDefaultAuditSchedule,
  buildNotificationDedupeKey,
  computeNextScheduledRunIso,
  evaluateUpcomingComplianceDeadlines,
  formatDeadlineBadge,
  isAuditScheduleDue,
  mutateScopedComplianceSchedule,
} from '../src/services/compliance-deadline-monitor';
import {
  Compliance30DayAlertBanner,
  ComplianceExpiryBadge,
} from '../src/components/modules/ComplianceWarningBadge';
import { createInMemoryPbosAdapter } from '../src/services/pbos-firestore-store.ts';
import { hasExactComplianceAuditScope } from '../src/services/compliance-audit-service.ts';
import { ComplianceAuditTrailPanel } from '../src/components/modules/ComplianceAuditTrailPanel';
import type {
  ComplianceLicenceRecord,
  EquipmentMaintenanceRecord,
  FacilityInspectionRecord,
} from '../src/services/compliance-facilities-service';

const REF_DATE = '2026-06-01T09:00:00.000Z';

const SAMPLE_LICENCES: ComplianceLicenceRecord[] = [
  {
    id: 'lic_expired',
    restaurantId: 1,
    organisationId: 1,
    ownerUid: 'u1',
    outletId: 'valayapatty-main',
    name: 'Fire & Rescue Safety NOC',
    licenceNumber: 'TN-FIRE-001',
    authority: 'TN Fire Services',
    expiryDate: '2026-05-28', // -4d
    renewalFeePaise: 150000,
    status: 'EXPIRED',
    createdAt: REF_DATE,
    updatedAt: REF_DATE,
  },
  {
    id: 'lic_18d',
    restaurantId: 1,
    organisationId: 1,
    ownerUid: 'u1',
    outletId: 'valayapatty-main',
    name: 'FSSAI Food Business Licence',
    licenceNumber: '12426001000123',
    authority: 'FSSAI Tamil Nadu',
    expiryDate: '2026-06-19', // +18d
    renewalFeePaise: 200000,
    status: 'EXPIRING_SOON',
    createdAt: REF_DATE,
    updatedAt: REF_DATE,
  },
  {
    id: 'lic_ok',
    restaurantId: 1,
    organisationId: 1,
    ownerUid: 'u1',
    outletId: 'valayapatty-main',
    name: 'TN Shops & Establishments',
    licenceNumber: 'TN-SE-882',
    authority: 'Labour Dept',
    expiryDate: '2026-11-30', // +182d
    renewalFeePaise: 50000,
    status: 'ACTIVE',
    createdAt: REF_DATE,
    updatedAt: REF_DATE,
  },
];

const SAMPLE_INSPECTIONS: FacilityInspectionRecord[] = [
  {
    id: 'insp_due_5d',
    restaurantId: 1,
    organisationId: 1,
    ownerUid: 'u1',
    outletId: 'valayapatty-main',
    recordKind: 'inspection',
    inspectionType: 'FSSAI_HYGIENE',
    title: 'Quarterly FSSAI Hygiene Audit',
    inspectorName: 'Officer Rajan',
    authority: 'FSSAI Tamil Nadu',
    inspectedAt: '2026-03-06',
    nextDueDate: '2026-06-06', // +5d
    result: 'PASS',
    score: 94,
    createdAt: REF_DATE,
    updatedAt: REF_DATE,
  },
  {
    id: 'insp_far',
    restaurantId: 1,
    organisationId: 1,
    ownerUid: 'u1',
    outletId: 'valayapatty-main',
    recordKind: 'inspection',
    inspectionType: 'MUNICIPAL_TRADE',
    title: 'Annual Panchayat Trade Visit',
    inspectorName: 'Inspector Mani',
    authority: 'Valayapatty Panchayat',
    inspectedAt: '2026-05-01',
    nextDueDate: '2027-05-01',
    result: 'PASS',
    createdAt: REF_DATE,
    updatedAt: REF_DATE,
  },
];

const SAMPLE_EQUIPMENT: EquipmentMaintenanceRecord[] = [
  {
    id: 'eq_due_12d',
    restaurantId: 1,
    organisationId: 1,
    ownerUid: 'u1',
    outletId: 'valayapatty-main',
    equipmentName: 'Deep Freezer #1',
    taskType: 'Compressor & Seal Inspection',
    nextDueAt: '2026-06-13', // +12d
    frequencyDays: 30,
    technician: 'CoolTech Service',
    isProtectedEquipment: true,
    status: 'SCHEDULED',
    createdAt: REF_DATE,
    updatedAt: REF_DATE,
  },
  {
    id: 'eq_completed',
    restaurantId: 1,
    organisationId: 1,
    ownerUid: 'u1',
    outletId: 'valayapatty-main',
    equipmentName: 'Coffee Brewer',
    taskType: 'Descaling',
    nextDueAt: '2026-06-02', // completed, should be excluded
    frequencyDays: 30,
    technician: 'Internal',
    isProtectedEquipment: true,
    status: 'COMPLETED',
    createdAt: REF_DATE,
    updatedAt: REF_DATE,
  },
];

test('evaluateUpcomingComplianceDeadlines flags licences, inspections, and equipment within 30 days sorted by urgency', () => {
  const summary = evaluateUpcomingComplianceDeadlines({
    licences: SAMPLE_LICENCES,
    inspections: SAMPLE_INSPECTIONS,
    equipment: SAMPLE_EQUIPMENT,
    leadWindowDays: 30,
    referenceDateIso: REF_DATE,
  });

  assert.equal(summary.totalUrgent30d, 4);
  assert.equal(summary.expiredCount, 1);
  assert.equal(summary.critical7dCount, 1);
  assert.equal(summary.expiringWithin30dCount, 2);
  assert.equal(summary.licencesExpiring30d, 2);
  assert.equal(summary.inspectionsDue30d, 1);
  assert.equal(summary.equipmentDue30d, 1);

  assert.deepEqual(
    summary.items.map((i) => i.id),
    ['lic_expired', 'insp_due_5d', 'eq_due_12d', 'lic_18d']
  );
  assert.equal(summary.items[0].severity, 'EXPIRED');
  assert.equal(summary.items[1].severity, 'CRITICAL');
  assert.equal(summary.items[2].severity, 'WARNING_30D');
  assert.equal(summary.items[3].severity, 'WARNING_30D');
});

test('formatDeadlineBadge labels EXPIRED, CRITICAL, and WARNING_30D clearly', () => {
  assert.deepEqual(formatDeadlineBadge(-3), {
    severity: 'EXPIRED',
    badgeLabel: 'EXPIRED · 3d overdue',
  });
  assert.deepEqual(formatDeadlineBadge(0), {
    severity: 'EXPIRED',
    badgeLabel: 'EXPIRES TODAY',
  });
  assert.deepEqual(formatDeadlineBadge(5), {
    severity: 'CRITICAL',
    badgeLabel: 'URGENT · 5d left',
  });
  assert.deepEqual(formatDeadlineBadge(22), {
    severity: 'WARNING_30D',
    badgeLabel: 'EXPIRING IN 22d',
  });
});

test('recurring audit schedule cadence, due evaluation, and daily notification deduplication work accurately', () => {
  const sched = buildDefaultAuditSchedule({
    restaurantId: 1,
    organisationId: 1,
    ownerUid: 'u1',
  });
  assert.equal(sched.enabled, true);
  assert.equal(sched.cadence, 'DAILY');
  assert.equal(sched.leadWindowDays, 30);

  const nextDaily = computeNextScheduledRunIso('DAILY', '2026-06-01T00:00:00.000Z');
  assert.equal(nextDaily, '2026-06-02T00:00:00.000Z');

  const next12h = computeNextScheduledRunIso('EVERY_12H', '2026-06-01T00:00:00.000Z');
  assert.equal(next12h, '2026-06-01T12:00:00.000Z');

  const nextWeekly = computeNextScheduledRunIso('WEEKLY', '2026-06-01T00:00:00.000Z');
  assert.equal(nextWeekly, '2026-06-08T00:00:00.000Z');

  assert.equal(
    isAuditScheduleDue({ enabled: false, nextRunAt: '2020-01-01T00:00:00.000Z' }),
    false
  );
  assert.equal(
    isAuditScheduleDue(
      { enabled: true, nextRunAt: '2026-06-01T00:00:00.000Z' },
      Date.parse('2026-06-01T01:00:00.000Z')
    ),
    true
  );
  assert.equal(
    isAuditScheduleDue(
      { enabled: true, nextRunAt: '2026-06-02T00:00:00.000Z' },
      Date.parse('2026-06-01T01:00:00.000Z')
    ),
    false
  );

  assert.equal(
    buildNotificationDedupeKey(1, 'lic_18d', '2026-06-01T15:20:00Z'),
    'comp_1_lic_18d_2026-06-01'
  );
});

test('ComplianceExpiryBadge, Compliance30DayAlertBanner, and ComplianceAuditTrailPanel render warning UI cleanly', () => {
  const expiredHtml = renderToStaticMarkup(
    React.createElement(ComplianceExpiryBadge, { daysRemaining: -2 })
  );
  assert.ok(expiredHtml.includes('EXPIRED · 2d overdue'));

  const warningHtml = renderToStaticMarkup(
    React.createElement(ComplianceExpiryBadge, { daysRemaining: 19 })
  );
  assert.ok(warningHtml.includes('EXPIRING IN 19d'));

  const bannerHtml = renderToStaticMarkup(
    React.createElement(Compliance30DayAlertBanner, {
      expiredCount: 1,
      expiringWithin30dCount: 3,
      licencesCount: 2,
      inspectionsCount: 1,
      equipmentCount: 1,
      unreadManagerAlerts: 2,
    })
  );
  assert.ok(bannerHtml.includes('Within 30 Days'));
  assert.ok(bannerHtml.includes('2 Manager Alerts'));

  const panelHtml = renderToStaticMarkup(
    React.createElement(ComplianceAuditTrailPanel, { restaurantId: 1, canManage: true })
  );
  assert.ok(panelHtml.includes('Recurring Automated Audit Check'));
  assert.ok(panelHtml.includes('Run Audit Check Now'));
  assert.ok(panelHtml.includes('Manager Deadline Notifications'));
});

test('Audit schedule first-time create and update preserve scope and refuse cross-outlet takeover', async () => {
  const adapter = createInMemoryPbosAdapter();
  const scope = { ownerUid: 'fixture-owner', organisationId: 12, restaurantId: 4, outletId: 'outlet-a', idToken: 'fixture', adapter };
  const created = await mutateScopedComplianceSchedule(scope, current => current);
  assert.equal(created.after.id, 'sched_audit_4');
  const disabled = await mutateScopedComplianceSchedule(scope, current => ({ ...current, enabled: false, nextRunAt: null }));
  assert.equal(disabled.after.enabled, false);
  await assert.rejects(mutateScopedComplianceSchedule({ ...scope, outletId: 'outlet-b' }, current => current));
  await assert.rejects(mutateScopedComplianceSchedule({ ...scope, organisationId: 13 }, current => current));
  await assert.rejects(mutateScopedComplianceSchedule({ ...scope, ownerUid: 'other-owner' }, current => current));
  assert.deepEqual((await mutateScopedComplianceSchedule(scope, current => current)).after, disabled.after);
});

test('Audit exports exclude ambiguous or conflicting outlet and restaurant scope', () => {
  const row = { restaurantId: 4, metadata: { restaurantId: 4, outletId: 'outlet-a' } };
  assert.equal(hasExactComplianceAuditScope(row, 4, 'outlet-a'), true);
  assert.equal(hasExactComplianceAuditScope(row, 4, 'outlet-b'), false);
  assert.equal(hasExactComplianceAuditScope({ ...row, restaurantId: 5 }, 4, 'outlet-a'), false);
  assert.equal(hasExactComplianceAuditScope({ metadata: { outletId: 'outlet-a' } }, 4, 'outlet-a'), false);
  assert.equal(hasExactComplianceAuditScope({ restaurantId: 4, metadata: {} }, 4, 'outlet-a'), false);
});
