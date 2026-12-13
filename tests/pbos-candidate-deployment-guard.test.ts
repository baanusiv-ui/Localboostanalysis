import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
test('candidate deployment remains manual, isolated and traffic preserving', () => {
 const wf=readFileSync('.github/workflows/pbos-candidate-deployment.yml','utf8');
 const script=readFileSync('scripts/pbos-candidate-deploy.py','utf8');
 assert.ok(wf.includes('workflow_dispatch:'));
 assert.ok(!/^  push:/m.test(wf));
 assert.ok(wf.includes('environment: pbos-candidate'));
 assert.ok(wf.includes('AUTHORIZE-PBOS-ZERO-TRAFFIC-CANDIDATE'));
 assert.ok(wf.includes('pbos-candidate-deploy@gen-lang-client-0958063085.iam.gserviceaccount.com'));
 assert.ok(!wf.includes('pbos-github-audit@'));
 assert.ok(wf.includes('pbos-emulator-ci.yml security-secrets.yml'));
 assert.ok(script.includes('"percent": 0, "tag": tag'));
 assert.ok(script.includes('PBOS_CANDIDATE_MODE'));
 assert.ok(script.includes('after_push.get("etag") == before.get("etag")'));
 assert.ok(script.includes('normalize_traffic(traffic_targets(final)) == normalize_traffic(expected)'));
});

test('candidate deployment Python logic passes offline synthetic cloud tests', () => {
 const result=spawnSync('python3',['-B','tests/pbos-candidate-deployment-guard.py'],{encoding:'utf8'});
 assert.equal(result.status,0, 'Offline candidate deployment tests failed');
});
