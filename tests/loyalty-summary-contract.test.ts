import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loyaltySelectedDay, parseLoyaltySummary } from '../src/services/loyalty-summary.mjs';

const FIXED_NOW = Date.parse('2026-12-22T12:00:00.000Z'); // 2026-12-22 17:30 IST

test('parseLoyaltySummary accepts null and valid past-day aggregates', () => {
  assert.equal(parseLoyaltySummary(null, FIXED_NOW), null);
  assert.deepEqual(
    parseLoyaltySummary(
      { revision: 1, businessDay: '2026-12-21', members: 140, redemptions: 12, customers: 40, returningCustomers: 10 },
      FIXED_NOW
    ),
    { revision: 1, businessDay: '2026-12-21', members: 140, redemptions: 12, customers: 40, returningCustomers: 10 }
  );
  assert.deepEqual(
    parseLoyaltySummary(
      { revision: 1, businessDay: '2026-12-21', members: 0, redemptions: 0, customers: 0, returningCustomers: 0 },
      FIXED_NOW
    ),
    { revision: 1, businessDay: '2026-12-21', members: 0, redemptions: 0, customers: 0, returningCustomers: 0 }
  );
});

test('parseLoyaltySummary rejects current/future IST days, invalid dates, negatives, floats, and returning > customers', () => {
  const invalid = [
    { revision: 1, businessDay: '2026-12-22', members: 1, redemptions: 0, customers: 1, returningCustomers: 0 }, // today IST
    { revision: 1, businessDay: '2026-12-23', members: 1, redemptions: 0, customers: 1, returningCustomers: 0 }, // future IST
    { revision: 1, businessDay: '2026-02-30', members: 1, redemptions: 0, customers: 1, returningCustomers: 0 }, // invalid date
    { revision: 1, businessDay: '2026-12-21', members: -1, redemptions: 0, customers: 1, returningCustomers: 0 }, // negative
    { revision: 1, businessDay: '2026-12-21', members: 1.5, redemptions: 0, customers: 1, returningCustomers: 0 }, // float
    { revision: 1, businessDay: '2026-12-21', members: 1, redemptions: 0, customers: 5, returningCustomers: 6 }, // returning > customers
  ];
  for (const row of invalid) {
    assert.throws(() => parseLoyaltySummary(row, FIXED_NOW), /Invalid loyalty (summary|day)/);
  }
});

test('pending SQL proposals enforce tenant/outlet isolation and RLS controls', () => {
  const dir = resolve('supabase/operations-proposals');
  for (const file of ['facility-events.sql', 'google-owner-broker.sql', 'loyalty-summary.sql', 'whatsapp-inbox.sql']) {
    const sql = readFileSync(resolve(dir, file), 'utf8').toLowerCase();
    assert.match(sql, /enable row level security/, `${file} missing ENABLE ROW LEVEL SECURITY`);
    assert.match(sql, /force row level security/, `${file} missing FORCE ROW LEVEL SECURITY`);
    assert.match(sql, /revoke all/, `${file} missing REVOKE ALL`);
    assert.match(sql, /create policy/, `${file} missing CREATE POLICY`);
  }
  const loyaltySql = readFileSync(resolve(dir, 'loyalty-summary.sql'), 'utf8');
  assert.match(loyaltySql, /organization_id='paanagam'/);
  assert.match(loyaltySql, /outlet_id='branch_valayapatty'/);
  const waSql = readFileSync(resolve(dir, 'whatsapp-inbox.sql'), 'utf8');
  assert.match(waSql, /coalesce\(/i);
  assert.match(waSql, /\(body \? 'id'\)/);
  assert.match(waSql, /jsonb_typeof\(body->'id'\)='string'/);
  assert.match(waSql, /\(body->>'id'\) is not null/i);
  assert.match(waSql, /whatsapp_inbox_received_at_idx/);
  assert.match(waSql, /\^\[A-Za-z0-9\._:-\]\{1,128\}\$/);
});

test('revision and selected IST day must be valid, past and within 90 days',()=>{
 assert.equal(loyaltySelectedDay('2026-12-21',FIXED_NOW),'2026-12-21');
 for(const day of ['2026-12-22','2026-02-30','2026-01-01', ['2026-12-21']]) assert.throws(()=>loyaltySelectedDay(day,FIXED_NOW));
 for(const revision of [0,-1,1.2,undefined]) assert.throws(()=>parseLoyaltySummary({businessDay:'2026-12-21',revision,members:1,redemptions:0,customers:1,returningCustomers:0},FIXED_NOW));
});
