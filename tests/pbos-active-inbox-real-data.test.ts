import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('active PBOS inbox QR uses dedicated identity and never a hardcoded default', () => {
  const card = readFileSync('src/components/WhatsAppInboxCard.tsx', 'utf8');
  const setup = readFileSync('src/components/modules/DashboardAndProfile.tsx', 'utf8');
  assert.ok(card.includes("whatsappPhone = ''"));
  assert.ok(card.includes('key={whatsappPhone}'));
  assert.ok(card.includes('lockPhone'));
  assert.ok(setup.includes('whatsappPhone={resolvePbosWhatsAppNumber(workspace)}'));
});

test('inbox excludes legacy demo templates and reports insertions, not confirmed sends', () => {
  const card = readFileSync('src/components/WhatsAppInboxCard.tsx', 'utf8');
  assert.ok(!card.includes('DEFAULT_TEMPLATES'));
  assert.ok(!card.includes('45 Heritage Avenue'));
  assert.ok(card.includes('item.isCustom === true'));
  assert.ok(card.includes('Inserted {t.useCount'));
  assert.ok(card.includes('Last inserted:'));
});
