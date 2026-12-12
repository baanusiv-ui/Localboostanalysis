import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (file: string) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
test('GBP settings use the independent backend status and offline authorization flow', () => {
  const panel = read('src/components/SmartGmbConnectionPanel.tsx');
  assert.match(panel, /google\/connection-status/);
  assert.match(panel, /google\/oauth\/authorize-url/);
  assert.match(panel, /status\?\.state === 'CONNECTED' && status\.connected/);
  assert.doesNotMatch(panel, /requestGoogleBusinessAccessToken|growthCreds\.googleConnected|localStorage|connection-registry/);
  const app = read('src/App.tsx');
  const settings = app.split("case 'settings:google_services':")[1].split('case ')[0];
  assert.match(settings, /SmartGmbConnectionPanel/);
  assert.doesNotMatch(settings, /MasterConnectedServicesModule/);
});
test('GBP background refresh guards current encrypted credential before updating it', () => {
  const server = read('server.ts');
  const refresh = server.split('gbpSyncManager.setTokenRefresher(async (ctx) => {')[1].split('gbpSyncManager.setOnStateChanged')[0];
  assert.match(refresh, /getMasterFirestore\(\)/);
  assert.match(refresh, /stored\.refreshToken !== ctx\.refreshToken/);
  assert.match(refresh, /current\.updateTime\?\.isEqual/);
  assert.match(refresh, /tx\.update\(credentialRef/);
  assert.doesNotMatch(refresh, /if \(ctx\.idToken\)/);
});
