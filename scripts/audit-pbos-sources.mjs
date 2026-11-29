import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

// Read-only static inventory. Never opens a database or executes source modules.
const root = process.cwd();
const output = path.join(root, 'docs/parity');
fs.mkdirSync(output, { recursive: true });
const repositories = [
  ['baanusiv-ui/Localboostanalysis', root],
  ['baanusiv-ui/paanagam-ai-pos', path.resolve(root, '../sources/paanagam-ai-pos')],
  ['baanusiv-ui/Paanagam-web', path.resolve(root, '../sources/baanusiv-website')],
  ['baanusiv-ui/paanagam-sop', path.resolve(root, '../sources/paanagam-sop')],
];
const matches = (text, regex) => [...text.matchAll(regex)].map((m) => m[1]);
const results = repositories.map(([repository, dir]) => {
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
  const files = execFileSync('git', ['ls-tree', '-r', 'HEAD'], { cwd: dir, encoding: 'utf8' })
    .trim().split(/\r?\n/).map((line) => {
      const [, blobSha, file] = line.match(/^\d+ blob (\w+)\t(.*)$/) || [];
      if (!file) return null;
      const entry = { path: file, blobSha };
      if (!/\.(tsx?|m?js|json|rules|prisma|ya?ml|html|css)$/.test(file) || /(?:^|\/)bun.lock$/.test(file)) return entry;
      const text = fs.readFileSync(path.join(dir, file), 'utf8');
      return { ...entry, workingContentSha256: crypto.createHash('sha256').update(text).digest('hex'),
        exports: matches(text, /export (?:async )?(?:const|function|class|interface|type)\s+(\w+)/g),
        firestoreCollectionLiterals: [...new Set(matches(text, /(?:collection|\.collection)\([^\n]*?['"]([\w-]+)['"]/g))],
        localStorageKeys: [...new Set(matches(text, /localStorage\.(?:getItem|setItem|removeItem)\(['"]([^'"]+)['"]/g))],
        sqliteTables: [...new Set(matches(text, /CREATE TABLE IF NOT EXISTS ([\w_]+)/g))],
        routeLiterals: [...new Set(matches(text, /(?:app|router|Router)\.(?:get|post|put|patch|delete)\(\s*['"]([^'"]+)['"]/g))],
      };
    }).filter(Boolean);
  return { repository, commit, note: repository.endsWith('/Localboostanalysis') ? 'File hashes reflect working changes; blob SHAs identify baseline HEAD.' : 'Read-only source checkout.', files };
});
const second = JSON.parse(fs.readFileSync(path.join(output, 'jothy-website-tree.json'), 'utf8'));
const first = results.find((r) => r.repository === 'baanusiv-ui/Paanagam-web');
const firstByPath = new Map(first.files.map((f) => [f.path, f]));
const comparison = second.files.map((f) => ({ path: f.path, jothyBlobSha: f.sha,
  baanusivBlobSha: firstByPath.get(f.path)?.blobSha || null,
  status: firstByPath.get(f.path)?.blobSha === f.sha ? 'IDENTICAL' : 'DIFFERENT',
}));
results.push({ repository: second.repository, commit: second.commit,
  note: 'Tree obtained via connected GitHub account; identical blob content inspected in first website checkout. Differing server.ts retrieved separately. Binary DB contents not read.',
  files: second.files });
fs.writeFileSync(path.join(output, 'source-inventory.json'), JSON.stringify({
  scope: 'Static source inventory; literals are discovery hints, not proof of runtime wiring or complete live collection enumeration.', repositories: results,
}, null, 2) + '\n');
fs.writeFileSync(path.join(output, 'website-comparison.json'), JSON.stringify({
  repositories: [first.repository, second.repository], files: comparison,
  recommendation: 'Preserve baanusiv-ui server.ts: adds HMAC-SHA256 signed Meta data-deletion callback and status endpoint. Other shared paths have identical Git blobs.',
}, null, 2) + '\n');
console.log(`Inventoried ${results.reduce((n, r) => n + r.files.length, 0)} tracked files across five repositories.`);
