import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

function* jsFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* jsFiles(path);
    else if (/\.m?js$/.test(entry.name)) yield path;
  }
}
let files = 0;
let heatmap = false;
let defective = 0;
for (const path of jsFiles(process.argv[2] || 'dist/assets')) {
  files++;
  const source = readFileSync(path, 'utf8');
  if (source.includes('Daily Customer Engagement Heatmap') &&
      source.includes('fill 160ms cubic-bezier(0.22, 1, 0.36, 1)')) heatmap = true;
  defective += [...source.matchAll(/\.transition\s*\(\s*\)\s*\.duration\s*\(\s*160\s*\)/g)].length;
}
console.log(JSON.stringify({ javascriptFiles: files, correctedHeatmapPresent: heatmap, defectiveTransitionCalls: defective }));
if (!files || !heatmap || defective) process.exitCode = 1;
