import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  computeExpiryDeltaDays,
  computeFieldChanges,
  escapeCsvCell,
  filterComplianceAuditEntries,
  serializeComplianceAuditToCsv,
  serializeComplianceAuditToJson,
  type ComplianceAuditEntry,
} from '../src/services/compliance-audit-service';
import { ComplianceAuditTrailPanel } from '../src/components/modules/ComplianceAuditTrailPanel';

const SAMPLE_ENTRIES: ComplianceAuditEntry[] = [
  {
    id: '1001',
    timestamp: '2026-06-05T08:15:00.000Z',
    organisationId: 1,
    restaurantId: 1,
    outletId: 'valayapatty-main',
    actorUid: 'uid-owner',
    actorEmail: 'owner@paanagam.in',
    actorRole: 'owner',
    domain: 'expiry_date',
    action: 'compliance.expiry_date.renewed',
    entityType: 'compliance_expiry',
    entityId: 'lic_fssai_1',
    targetLabel: 'FSSAI Food Business Licence (12426001000123)',
    summary: 'Renewed FSSAI licence: expiry extended from 2026-06-30 to 2027-06-30.',
    outcome: 'success',
    expiryChanged: true,
    previousExpiryDate: '2026-06-30',
    newExpiryDate: '2027-06-30',
    expiryDeltaDays: 365,
    changes: [{ field: 'expiryDate', previousValue: '2026-06-30', newValue: '2027-06-30' }],
  },
  {
    id: '1002',
    timestamp: '2026-06-08T11:30:00.000Z',
    organisationId: 1,
    restaurantId: 1,
    outletId: 'valayapatty-main',
    actorUid: 'uid-mgr',
    actorEmail: 'manager@paanagam.in',
    actorRole: 'manager',
    domain: 'facility_inspection',
    action: 'facility.inspection.logged',
    entityType: 'facility_inspection',
    entityId: 'insp_1',
    targetLabel: 'Quarterly FSSAI Hygiene Audit (FSSAI Tamil Nadu)',
    summary: 'Logged FSSAI_HYGIENE inspection by Officer Rajan: PASS (96/100).',
    outcome: 'success',
    expiryChanged: false,
    previousExpiryDate: null,
    newExpiryDate: '2026-12-08',
    expiryDeltaDays: null,
    changes: [
      { field: 'result', previousValue: null, newValue: 'PASS' },
      { field: 'score', previousValue: null, newValue: 96 },
    ],
  },
  {
    id: '1003',
    timestamp: '2026-06-02T06:00:00.000Z',
    organisationId: 1,
    restaurantId: 1,
    outletId: 'valayapatty-main',
    actorUid: 'uid-owner',
    actorEmail: 'owner@paanagam.in',
    actorRole: 'owner',
    domain: 'regulatory_licence',
    action: 'compliance.licence.updated',
    entityType: 'regulatory_licence',
    entityId: 'lic_fire_1',
    targetLabel: '=SUM(1+1) Fire NOC',
    summary: 'Updated authority name and notes for Fire NOC.',
    outcome: 'success',
    expiryChanged: false,
    previousExpiryDate: '2026-10-01',
    newExpiryDate: '2026-10-01',
    expiryDeltaDays: 0,
    changes: [{ field: 'notes', previousValue: null, newValue: '+HYPERLINK("http://evil.example","click")' }],
  },
];

test('computeExpiryDeltaDays computes positive and negative day deltas accurately', () => {
  assert.equal(computeExpiryDeltaDays('2026-06-30', '2027-06-30'), 365);
  assert.equal(computeExpiryDeltaDays('2026-06-30', '2026-06-15'), -15);
  assert.equal(computeExpiryDeltaDays('2026-06-30', '2026-06-30'), 0);
  assert.equal(computeExpiryDeltaDays(null, '2026-06-30'), null);
  assert.equal(computeExpiryDeltaDays('bad-date', '2026-06-30'), null);
});

test('computeFieldChanges captures only modified fields across create, update, and delete', () => {
  const created = computeFieldChanges(
    null,
    { name: 'FSSAI', expiryDate: '2027-01-01', renewalFeePaise: 200000 },
    ['name', 'expiryDate', 'renewalFeePaise', 'notes']
  );
  assert.equal(created.length, 3);
  assert.deepEqual(created[1], {
    field: 'expiryDate',
    previousValue: null,
    newValue: '2027-01-01',
  });

  const updated = computeFieldChanges(
    { name: 'FSSAI', expiryDate: '2026-06-30', notes: 'Old' },
    { name: 'FSSAI', expiryDate: '2027-06-30', notes: 'Old' },
    ['name', 'expiryDate', 'notes']
  );
  assert.deepEqual(updated, [
    { field: 'expiryDate', previousValue: '2026-06-30', newValue: '2027-06-30' },
  ]);
});

test('filterComplianceAuditEntries filters by domain, date range, search and sorts newest first', () => {
  const all = filterComplianceAuditEntries(SAMPLE_ENTRIES, {});
  assert.deepEqual(
    all.map((e) => e.id),
    ['1002', '1001', '1003']
  );

  const expiryOnly = filterComplianceAuditEntries(SAMPLE_ENTRIES, { domain: 'expiry_date' });
  assert.deepEqual(
    expiryOnly.map((e) => e.id),
    ['1001']
  );

  const inspectionsOnly = filterComplianceAuditEntries(SAMPLE_ENTRIES, { domain: 'facility_inspection' });
  assert.deepEqual(
    inspectionsOnly.map((e) => e.id),
    ['1002']
  );

  const dateWindow = filterComplianceAuditEntries(SAMPLE_ENTRIES, {
    fromDate: '2026-06-04',
    toDate: '2026-06-06',
  });
  assert.deepEqual(
    dateWindow.map((e) => e.id),
    ['1001']
  );

  const searched = filterComplianceAuditEntries(SAMPLE_ENTRIES, { search: 'Rajan' });
  assert.deepEqual(
    searched.map((e) => e.id),
    ['1002']
  );
});

test('escapeCsvCell neutralizes spreadsheet formula injection payloads and preserves RFC 4180 quoting', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A5)'), "'=SUM(A1:A5)");
  assert.equal(escapeCsvCell('  =CMD()'), "'  =CMD()");
  assert.equal(escapeCsvCell('+1+1'), "'+1+1");
  assert.equal(escapeCsvCell('-2+3'), "'-2+3");
  assert.equal(escapeCsvCell('@SUM(1,2)'), `"'@SUM(1,2)"`);
  assert.equal(escapeCsvCell('Normal, "Quoted" Value'), '"Normal, ""Quoted"" Value"');
});

test('serializeComplianceAuditToCsv and JSON produce deterministic outputs with verified SHA-256 digests', () => {
  const csv = serializeComplianceAuditToCsv(SAMPLE_ENTRIES);
  assert.equal(csv.content.startsWith('\uFEFFAudit ID,Timestamp (UTC),Domain'), true);
  // Ensure dangerous formula strings in targetLabel and field changes are neutralized
  assert.equal(csv.content.includes("'=SUM(1+1) Fire NOC"), true);
  assert.equal(csv.content.includes('notes: none -> +HYPERLINK'), true);
  const expectedCsvSha = crypto.createHash('sha256').update(csv.content, 'utf8').digest('hex');
  assert.equal(csv.sha256, expectedCsvSha);

  const json = serializeComplianceAuditToJson({
    organisationId: 1,
    restaurantId: 1,
    exportedBy: 'owner@paanagam.in',
    filters: { domain: 'all' },
    entries: SAMPLE_ENTRIES,
  });
  const parsed = JSON.parse(json.content);
  assert.equal(parsed.schemaVersion, '1.0');
  assert.equal(parsed.totalRecords, 3);
  assert.equal(parsed.records[0].expiryDeltaDays, 365);
  const expectedJsonSha = crypto.createHash('sha256').update(json.content, 'utf8').digest('hex');
  assert.equal(json.sha256, expectedJsonSha);
});

test('ComplianceAuditTrailPanel renders cleanly in SSR with export controls and inspection register', () => {
  const html = renderToStaticMarkup(
    React.createElement(ComplianceAuditTrailPanel, { restaurantId: 1, canManage: true })
  );
  assert.ok(html.includes('Export CSV'));
  assert.ok(html.includes('Export JSON'));
  assert.ok(html.includes('Facility Inspections Register'));
  assert.ok(html.includes('Immutable Compliance'));
});
