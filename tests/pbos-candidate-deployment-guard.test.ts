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
 assert.ok(script.includes('normalize_traffic(traffic_targets(service)) == normalize_traffic(targets)'));
 assert.ok(script.includes('check_created_candidate(created, targets, revision, updated_template)'));
 assert.ok(script.includes('check_created_candidate(before_tag, targets, revision, updated_template)'));
 assert.ok(script.includes('check_created_candidate(final, tagged_targets, revision, updated_template)'));
 assert.ok(script.includes('before_tag.get("etag") == created["etag"]'));
 assert.ok(script.includes('validate_release_payload(tag_payload, "traffic")'));
});

test('candidate deployment Python logic passes offline synthetic cloud tests', () => {
 const pythonBin = ['python3', 'python'].find((cmd) => spawnSync(cmd, ['--version'], { encoding: 'utf8' }).status === 0) ?? 'python3';
 const result=spawnSync(pythonBin,['-B','tests/pbos-candidate-deployment-guard.py'],{encoding:'utf8'});
 assert.equal(result.status,0, 'Offline candidate deployment tests failed');
});

test('browser-key transfer is fixed to the approved resource and environment', () => {
 const script=readFileSync('scripts/configure-pbos-candidate-browser-key.sh','utf8');
 const wf=readFileSync('.github/workflows/pbos-candidate-deployment.yml','utf8');
 assert.ok(script.includes('324b8943-23a2-44be-97dc-cf7078b0cb11'));
 assert.ok(script.includes('ENVIRONMENT=pbos-candidate'));
 assert.ok(script.includes('gh secret set "$SECRET" --repo "$REPO" --env "$ENVIRONMENT"'));
 assert.ok(script.includes('trap \'unset VALUE\' EXIT'));
 assert.ok(wf.includes('Missing PBOS_CANDIDATE_BROWSER_KEY_V2'));
 const bashCandidates = process.platform === 'win32' ? ['C:\\Program Files\\Git\\bin\\bash.exe', 'bash'] : ['bash'];
 const bashBin = bashCandidates.find((cmd) => spawnSync(cmd, ['--version'], { encoding: 'utf8' }).status === 0) ?? 'bash';
 assert.equal(spawnSync(bashBin,['-n','scripts/configure-pbos-candidate-browser-key.sh']).status,0);
});
