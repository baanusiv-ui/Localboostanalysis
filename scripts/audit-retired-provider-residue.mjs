/** Read-only tracked-source inventory. Never emits matched text, values or credentials. */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const files = execFileSync('git', ['ls-files', '-z'], { maxBuffer: 16 * 1024 * 1024 }).toString().split('\0').filter(Boolean);
const patterns = [
  ['provider_hostname', /(?:^|[^a-z])(?:[a-z0-9-]+\.)*make\.com\b/i],
  ['provider_env', /\bMAKE_[A-Z][A-Z0-9_]*\b/],
  ['retired_implementation', /make-automation-engine|MakeAutomationModule|makeDaily6AmScheduler|makeProtectedRouter|makeCallbackRouter/],
  ['retired_record', /pbosMake(?:Config|Jobs|Analytics)|make_router|make_scheduled_post|makeJobId|lastDryRunJobId|lastDryRunAt|dailyBatchIstDate|_make_connect/],
  ['retired_endpoint', /\/api\/v1\/(?:pbos\/)?make(?:\/|['"`])|\/callbacks\/make\b/],
];
const matches = [], skippedBinary = [], errors = [];
for (const path of files) {
  if (path === 'scripts/audit-retired-provider-residue.mjs') continue;
  let raw;
  try { raw = readFileSync(path); } catch { errors.push(path); continue; }
  if (raw.includes(0) || /\.(?:gz|zip|tar|7z|rar|pdf|png|jpg|jpeg|webp|woff2?)$/i.test(path)) { skippedBinary.push(path); continue; }
  const lines = raw.toString('utf8').split(/\r?\n/);
  const counts = Object.fromEntries(patterns.map(([name, regex]) => [name, lines.filter(line => regex.test(line)).length]).filter(([,count]) => count > 0));
  if (Object.keys(counts).length) matches.push({path, counts, scope: path.startsWith('tests/') ? 'test' : path.startsWith('docs/') ? 'documentation' : path.startsWith('.backups/') ? 'historical_snapshot' : 'review'});
}
console.log(JSON.stringify({trackedFiles: files.length, matchedFiles: matches.length, matches, skippedBinary, unreadableFiles: errors}, null, 2));
if (errors.length) process.exitCode = 1;
