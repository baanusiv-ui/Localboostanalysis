import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  computeNextRenewalExpiry,
  belongsToFacilitiesScope,
  DEFAULT_CLOSING_CHECKLIST_ITEMS,
  DEFAULT_OPENING_CHECKLIST_ITEMS,
  evaluateComplianceLicence,
  evaluateMaintenanceStatus,
  isPrivacyExcludedCameraZone,
  isProtectedCriticalEquipment,
  isValidIsoDate,
  STATUTORY_LICENCE_PRESETS,
} from '../src/services/compliance-facilities-service';
import {
  ComplianceFacilitiesModule,
  type ComplianceFacilitiesMode,
} from '../src/components/modules/ComplianceFacilitiesModule';

test('evaluateComplianceLicence computes exact 90/60/30/15/7/3/1-day countdown tiers', () => {
  const ref = '2026-06-01T10:00:00Z';

  assert.equal(evaluateComplianceLicence({ id: '1', expiryDate: '2026-05-20' }, ref).alertTier, 'EXPIRED');
  assert.equal(evaluateComplianceLicence({ id: '1', expiryDate: '2026-05-20' }, ref).computedStatus, 'EXPIRED');

  assert.equal(evaluateComplianceLicence({ id: '2', expiryDate: '2026-06-01' }, ref).alertTier, 'EXPIRED');
  assert.equal(evaluateComplianceLicence({ id: '2', expiryDate: '2026-06-01' }, ref).alertLabel, 'Expires Today');

  assert.equal(evaluateComplianceLicence({ id: '3', expiryDate: '2026-06-02' }, ref).alertTier, 'URGENT_1D');
  assert.equal(evaluateComplianceLicence({ id: '3', expiryDate: '2026-06-02' }, ref).computedStatus, 'EXPIRING_SOON');

  assert.equal(evaluateComplianceLicence({ id: '4', expiryDate: '2026-06-04' }, ref).alertTier, 'URGENT_3D');
  assert.equal(evaluateComplianceLicence({ id: '5', expiryDate: '2026-06-08' }, ref).alertTier, 'URGENT_7D');
  assert.equal(evaluateComplianceLicence({ id: '6', expiryDate: '2026-06-16' }, ref).alertTier, 'WARN_15D');
  assert.equal(evaluateComplianceLicence({ id: '7', expiryDate: '2026-07-01' }, ref).alertTier, 'WARN_30D');
  assert.equal(evaluateComplianceLicence({ id: '7', expiryDate: '2026-07-01' }, ref).computedStatus, 'EXPIRING_SOON');

  assert.equal(evaluateComplianceLicence({ id: '8', expiryDate: '2026-07-25' }, ref).alertTier, 'NOTICE_60D');
  assert.equal(evaluateComplianceLicence({ id: '8', expiryDate: '2026-07-25' }, ref).computedStatus, 'ACTIVE');

  assert.equal(evaluateComplianceLicence({ id: '9', expiryDate: '2026-08-20' }, ref).alertTier, 'NOTICE_90D');
  assert.equal(evaluateComplianceLicence({ id: '10', expiryDate: '2026-12-31' }, ref).alertTier, 'COMPLIANT');

  const invalid = evaluateComplianceLicence({ id: '11', expiryDate: 'not-a-date' }, ref);
  assert.equal(invalid.alertLabel, 'Invalid Expiry Date');
  assert.equal(invalid.computedStatus, 'EXPIRING_SOON');
});

test('computeNextRenewalExpiry extends future dates and resets expired dates from today', () => {
  const futureYear = new Date().getUTCFullYear() + 2;
  const futureExpiry = `${futureYear}-03-15`;
  assert.equal(computeNextRenewalExpiry(futureExpiry, 1), `${futureYear + 1}-03-15`);
  assert.equal(computeNextRenewalExpiry(futureExpiry, 3), `${futureYear + 3}-03-15`);

  const renewedFromPast = computeNextRenewalExpiry('2020-01-01', 1);
  assert.equal(isValidIsoDate(renewedFromPast), true);
  assert.ok(renewedFromPast > new Date().toISOString().slice(0, 10));
});

test('isProtectedCriticalEquipment locks critical cafe/POS infrastructure against auto cutoff', () => {
  for (const name of [
    'Deep Freezer #1',
    'Milk Chiller',
    'South Indian Coffee Brewer',
    'Billing POS Terminal',
    'CCTV NVR Gateway',
    'Online UPS 3kVA',
    'Snacks Deep Fryer',
  ]) {
    assert.equal(isProtectedCriticalEquipment(name), true, `Expected ${name} to be protected`);
  }

  for (const nonCritical of ['Front Signboard LED', 'Dining Ambient Lights', 'Patio Exhaust Fan']) {
    assert.equal(isProtectedCriticalEquipment(nonCritical), false, `Expected ${nonCritical} not to be locked`);
  }
});

test('isPrivacyExcludedCameraZone blocks restricted private zones and allows operational zones', () => {
  for (const restricted of ['Customer Restroom', 'Staff Washroom', 'Changing Room', 'Break Room', 'Staff Locker']) {
    assert.equal(isPrivacyExcludedCameraZone(restricted), true, `Expected ${restricted} to be privacy-blocked`);
  }

  for (const allowed of ['Front Counter / POS', 'Coffee Brewing Line', 'Main Dining Hall', 'Storage Entrance']) {
    assert.equal(isPrivacyExcludedCameraZone(allowed), false, `Expected ${allowed} to be allowed`);
  }
});

test('evaluateMaintenanceStatus classifies OVERDUE, DUE, SCHEDULED, and COMPLETED accurately', () => {
  const ref = '2026-06-10T00:00:00Z';
  assert.equal(evaluateMaintenanceStatus({ nextDueAt: '2026-06-09', status: 'SCHEDULED' }, ref), 'OVERDUE');
  assert.equal(evaluateMaintenanceStatus({ nextDueAt: '2026-06-12', status: 'SCHEDULED' }, ref), 'DUE');
  assert.equal(evaluateMaintenanceStatus({ nextDueAt: '2026-06-25', status: 'SCHEDULED' }, ref), 'SCHEDULED');
  assert.equal(evaluateMaintenanceStatus({ nextDueAt: '2026-06-01', status: 'COMPLETED' }, ref), 'COMPLETED');
});

test('statutory presets and default checklists are populated', () => {
  assert.ok(STATUTORY_LICENCE_PRESETS.length >= 6);
  assert.ok(DEFAULT_OPENING_CHECKLIST_ITEMS.length >= 4);
  assert.ok(DEFAULT_CLOSING_CHECKLIST_ITEMS.length >= 4);
});

test('ComplianceFacilitiesModule renders cleanly across all 7 modes without duplicate React keys', () => {
  const modes: ComplianceFacilitiesMode[] = [
    'compliance_licences',
    'compliance_audit',
    'cctv_vision',
    'workforce_intelligence',
    'energy_management',
    'equipment_maintenance',
    'housekeeping',
  ];

  const warnings: string[] = [];
  const origError = console.error;
  console.error = (...args: unknown[]) => {
    warnings.push(args.map((a) => String(a)).join(' '));
  };

  try {
    for (const mode of modes) {
      const html = renderToStaticMarkup(
        React.createElement(ComplianceFacilitiesModule, {
          restaurantId: 1,
          mode,
          canManage: true,
        })
      );
      assert.ok(html.length > 100, `Expected non-empty render for mode ${mode}`);
    }
  } finally {
    console.error = origError;
  }

  const keyWarnings = warnings.filter((w) => w.includes('same key'));
  assert.equal(keyWarnings.length, 0, `Unexpected duplicate React key warnings: ${keyWarnings.join('; ')}`);
});

test('facilities persistence rejects mismatched or ambiguous record scope', () => {
  const record = { ownerUid: 'owner-a', organisationId: 1, restaurantId: 2, outletId: 'outlet-a' };
  const accepts = (value: Record<string, unknown> | null) => belongsToFacilitiesScope(value, 'owner-a', 1, 2, 'outlet-a');
  assert.equal(accepts(record), true);
  assert.equal(accepts({ ...record, ownerUid: 'owner-b' }), false);
  assert.equal(accepts({ ...record, organisationId: 9 }), false);
  assert.equal(accepts({ ...record, restaurantId: 9 }), false);
  assert.equal(accepts({ ...record, outletId: 'outlet-b' }), false);
  assert.equal(accepts({ ...record, restaurantId: undefined }), false);
  assert.equal(accepts({ ...record, outletId: undefined }), false);
  assert.equal(accepts(null), false);
});
