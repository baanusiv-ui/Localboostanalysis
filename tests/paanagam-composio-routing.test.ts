import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getPaanagamComposioSessionConfig,
  PAANAGAM_COMPOSIO_ROUTING,
  selectPaanagamRoute,
} from '../src/config/paanagamComposioRouting.ts';

const valid = {
  identityVerified: true,
  staffAuthorized: false,
  confidence: 0.95,
};
test('shared routing policy assigns a single owner and gates staff-only reports', () => {
  assert.equal(selectPaanagamRoute({ ...valid, intent: 'receipt_resend' }), 'pos');
  assert.equal(selectPaanagamRoute({ ...valid, intent: 'customer_enquiry' }), 'pbos');
  assert.equal(selectPaanagamRoute({ ...valid, intent: 'qr_registration' }), 'pbos');
  assert.equal(selectPaanagamRoute({ ...valid, intent: 'marketing_opt_out', confidence: 0 }), 'pbos');
  assert.equal(selectPaanagamRoute({ ...valid, intent: 'owner_report' }), 'review');
  assert.equal(selectPaanagamRoute({ ...valid, intent: 'owner_report', staffAuthorized: true }), 'pbos');
  assert.equal(selectPaanagamRoute({ ...valid, intent: 'receipt_lookup', identityVerified: false }), 'review');
  assert.equal(selectPaanagamRoute({ ...valid, intent: 'receipt_lookup', confidence: 0.5 }), 'review');
  assert.equal(selectPaanagamRoute({ ...valid, intent: 'receipt_lookup', confidence: NaN }), 'review');
  assert.equal(selectPaanagamRoute({ ...valid, intent: 'unexpected_tool' }), 'review');
});
test('Composio routing session is disabled by default and never grants send tools', () => {
  assert.equal(getPaanagamComposioSessionConfig({}), null);
  const env = {
    PAANAGAM_COMPOSIO_ROUTING_ENABLED: '1',
    PBOS_WHATSAPP_SHARED_SENDER_ENABLED: '1',
    PBOS_WHATSAPP_INBOX_WORKER_ENABLED: '1',
    WHATSAPP_PHONE_NUMBER_ID: PAANAGAM_COMPOSIO_ROUTING.identity.phoneNumberId,
    WHATSAPP_WABA_ID: PAANAGAM_COMPOSIO_ROUTING.identity.wabaId,
    WHATSAPP_META_APP_ID: PAANAGAM_COMPOSIO_ROUTING.identity.appId,
    COMPOSIO_USER_ID: 'unit-test-user',
    COMPOSIO_WHATSAPP_CONNECTED_ACCOUNT_ID: 'unit-test-account',
    COMPOSIO_API_KEY: 'unit-test-placeholder',
  };
  for (const key of Object.keys(env)) {
    assert.equal(getPaanagamComposioSessionConfig({ ...env, [key]: '' }), null, key);
  }
  const config = getPaanagamComposioSessionConfig(env);
  assert.ok(config);
  assert.deepEqual(config.options.toolkits, ['whatsapp']);
  assert.deepEqual(config.options.connectedAccounts, { whatsapp: ['unit-test-account'] });
  assert.equal(config.options.manageConnections, false);
  assert.equal(config.options.sandbox.enable, false);
  assert.ok(config.options.tools.whatsapp.enable.every(tool => !tool.includes('SEND')));
  assert.ok(!JSON.stringify(config).includes(env.COMPOSIO_API_KEY));
});
