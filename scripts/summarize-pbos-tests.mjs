import fs from 'node:fs';
const read = (file) => fs.readFileSync(`docs/${file}`, 'utf8').replace(/\x1B\[[0-9;]*m/g, '');
const nodeSummary = (text) => Object.fromEntries(['tests','suites','pass','fail','cancelled','skipped'].map((key) =>
  [key, Number(text.match(new RegExp(`ℹ ${key} (\\d+)`))?.[1] ?? -1)]));
const failures = (text) => [...new Set([...text.matchAll(/^✖ (.+?) \([\d.]+ms\)$/gm)].map((m) => m[1]))].sort();
const baseline = read('pbos-baseline-test.log'); const broad = read('pbos-final-all-tests.log');
const focused = read('pbos-recovery-test.log'); const offline = read('pbos-offline-test.log');
const original = read('pbos-original-pos-test.log'); const emulator = read('pbos-emulator-test.log');
const result = {
  node: process.version, baselineCommit: 'b46791aaba2acb0b2c04ed65d32ed55013fefd26',
  unchangedBaseline: nodeSummary(baseline), broadWorkingRun: nodeSummary(broad),
  baselineFailureNames: failures(baseline), broadFailureNames: failures(broad),
  newBroadFailureNames: failures(broad).filter((name) => !failures(baseline).includes(name)),
  pbosFocused: nodeSummary(focused), offlineQueue: nodeSummary(offline),
  originalPosTests: Number(original.match(/Tests\s+(\d+) passed/)?.[1] ?? -1),
  emulator: nodeSummary(emulator),
  typecheckPassed: !read('pbos-typecheck.log').includes('error TS'),
  buildPassed: read('pbos-build.log').includes('built in'),
  limitations: ['Broad run was completed before final two focused billing tests were added; final focused run includes them.',
    'Broad baseline and working runs share the installed dependency set, not a historical bun.lock install.',
    'Tests do not certify complete module parity, physical browser/device restart, printers, or live providers.'],
};
for (const summary of [result.unchangedBaseline, result.broadWorkingRun, result.pbosFocused, result.offlineQueue, result.emulator]) {
  if (Object.values(summary).some((value) => value < 0)) throw new Error('A test log is incomplete; wait for the test process before summarizing.');
}
fs.writeFileSync('docs/parity/test-results.json', JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));
