import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('PBOS WhatsApp setup uses the existing verified status card instead of inferring verification from a stored token', () => {
  const source = readFileSync('src/components/modules/DashboardAndProfile.tsx', 'utf8');
  const start = source.indexOf('{/* 2. WhatsApp Business Cloud API Configuration Card */}');
  const end = source.indexOf("{(!waConnected || expandedChannels['whatsapp']) && (", start);
  assert.ok(start >= 0 && end > start);
  assert.equal(source.match(/<WhatsAppStatusCard\b/g)?.length, 1);
  assert.ok(!source.slice(start, end).includes('CONNECTED_VERIFIED'));
  assert.ok(!source.slice(start, end).includes('animate-ping'));
  assert.ok(source.slice(start, end).includes('Configured phone:'));
  const status = readFileSync('src/components/WhatsAppStatusCard.tsx', 'utf8');
  assert.ok(status.includes("currentRegistry?.canonicalState || 'UNKNOWN'"));
});
