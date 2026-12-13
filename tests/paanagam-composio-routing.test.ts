import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getPaanagamComposioSessionConfig,
  isPaanagamSavedPolicySafe,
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
    COMPOSIO_SESSION_CONFIG_ID: PAANAGAM_COMPOSIO_ROUTING.sessionConfigId,
    COMPOSIO_USER_ID: 'unit-test-user',
    COMPOSIO_WHATSAPP_CONNECTED_ACCOUNT_ID: PAANAGAM_COMPOSIO_ROUTING.connectedAccountId,
    COMPOSIO_API_KEY: 'unit-test-placeholder',
  };
  for (const key of Object.keys(env)) {
    assert.equal(getPaanagamComposioSessionConfig({ ...env, [key]: '' }), null, key);
  }
  const config = getPaanagamComposioSessionConfig(env);
  assert.ok(config);
  assert.deepEqual(config.options.experimental, { sessionConfigId: PAANAGAM_COMPOSIO_ROUTING.sessionConfigId });
  assert.equal('toolkits' in config.options, false);
  assert.equal('tools' in config.options, false);
  assert.equal('tags' in config.options, false);
  assert.deepEqual(config.options.connectedAccounts, { whatsapp: [PAANAGAM_COMPOSIO_ROUTING.connectedAccountId] });
  assert.equal(getPaanagamComposioSessionConfig({ ...env, COMPOSIO_WHATSAPP_CONNECTED_ACCOUNT_ID: 'ca_wrong_account' }), null);
  assert.equal(config.options.manageConnections, false);
  assert.equal(config.options.sandbox.enable, false);
  assert.ok(PAANAGAM_COMPOSIO_ROUTING.readTools.every(tool => !tool.includes('SEND')));
  assert.ok(!JSON.stringify(config).includes(env.COMPOSIO_API_KEY));
});

test('saved policy must explicitly allow exactly the three approved read tools', () => {
  const policy = {
    id: PAANAGAM_COMPOSIO_ROUTING.sessionConfigId,
    archived: false,
    config: {
      toolkits: { enable: ['whatsapp'] },
      tools: { whatsapp: { enable: [...PAANAGAM_COMPOSIO_ROUTING.readTools] } },
    },
  };
  assert.equal(isPaanagamSavedPolicySafe(policy), true);
  assert.equal(isPaanagamSavedPolicySafe({ ...policy, archived: true }), false);
  assert.equal(isPaanagamSavedPolicySafe({ ...policy, id: 'sc_wrong' }), false);
  assert.equal(isPaanagamSavedPolicySafe({ ...policy, config: { ...policy.config, tools: { whatsapp: { tags: { enable: ['readOnlyHint'] } } } } }), false);
  assert.equal(isPaanagamSavedPolicySafe({ ...policy, config: { ...policy.config, tools: { whatsapp: { enable: [...PAANAGAM_COMPOSIO_ROUTING.readTools, 'WHATSAPP_DOWNLOAD_MEDIA'] } } } }), false);
  assert.equal(isPaanagamSavedPolicySafe({ ...policy, config: { ...policy.config, toolkits: { enable: ['whatsapp', 'gmail'] } } }), false);
});
