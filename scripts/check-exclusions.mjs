/* global process, console */
import fs from 'node:fs';
import path from 'node:path';

const FORBIDDEN_DIRS = ['pos', 'cashier', 'falooda', 'kot', 'invoicing', 'storefront', 'metricool', 'openrouter', 'gst'];
const ROOTS = ['src/modules', 'server/modules'];

let violations = 0;

for (const root of ROOTS) {
  const fullRoot = path.resolve(process.cwd(), root);
  if (!fs.existsSync(fullRoot)) continue;
  for (const entry of fs.readdirSync(fullRoot)) {
    const lower = entry.toLowerCase();
    if (FORBIDDEN_DIRS.some((term) => lower.includes(term))) {
      console.error(`Exclusion violation found: ${path.join(root, entry)}`);
      violations++;
    }
  }
}

if (violations > 0) {
  process.exit(1);
}

console.log('Exclusion check passed: no excluded modules present.');
