import fs from 'node:fs';
const read = (name) => fs.readFileSync(`docs/${name}`, 'utf8').replace(/\x1B\[[0-9;]*m/g, '');
const node = (name) => {
  const content = read(name); const result = Object.fromEntries(['tests','pass','fail'].map((key) => [key, Number(content.match(new RegExp(`ℹ ${key} (\\d+)`))?.[1] ?? -1)]));
  if (Object.values(result).some((value) => value < 0)) throw new Error(`Incomplete log: ${name}`);
  return result;
};
const vitest = (name) => {
  const text = read(name); const match = text.match(/Tests\s+(\d+) passed/);
  if (!match) throw new Error(`Incomplete or failing Vitest log: ${name}`);
  return { passed: Number(match[1]) };
};
const matrix = JSON.parse(fs.readFileSync('docs/parity/feature-parity-matrix.json', 'utf8')).features;
const result = {
  parentCommit: 'c25bd2d3bda616ee3489c620e97813365f364829', checkpoint: 'Original POS production adapters and durable receipt prerequisites',
  batchAdapterTests: node('phase2-batch-ab-tests.log'), pbosRegression: node('phase2-existing-tests.log'),
  offline: node('phase2-offline.log'), originalPos: vitest('phase2-original.log'),
  emulator: node('phase2-emulator.log'), uiApiFirestore: vitest('phase2-ui.log'), navigation: node('phase2-navigation-tests.log'),
  broadRegressionDuringCheckpoint: node('phase2-full-regression.log'),
  broadRegressionNotes: 'Socket-enabled test mode removed several sandbox-only failures. This earlier broad run found 8 baseline failures and one imported-table regression; the table regression is fixed and its focused tests pass. Broad suite must be rerun after remaining baseline fixes; it is not certified green.',
  typecheckPassed: !read('phase2-typecheck.log').includes('error TS'), buildPassed: read('phase2-build.log').includes('built in'),
  featureCount: matrix.length, completeFeatures: matrix.filter((row) => row.classification === 'COMPLETE').length,
  incompleteFeatures: matrix.filter((row) => row.classification !== 'COMPLETE').length,
  productionReady: false,
  acceptanceLimitations: ['UI acceptance uses the actual React component, controlled verified identity/membership, real HTTP permission middleware and demo Firestore; it does not claim a physical browser/printer run.',
    'No production data, live provider calls, deployment or migration was used.', 'Batches B–K remain incomplete; checkpoint progress is not full Batch A–K acceptance.'],
};
for (const group of [result.batchAdapterTests, result.pbosRegression, result.offline, result.emulator, result.navigation]) {
  if (group.fail !== 0) throw new Error('A mandatory checkpoint test failed.');
}
if (!result.typecheckPassed || !result.buildPassed) throw new Error('Typecheck/build failed.');
fs.writeFileSync('docs/parity/phase2-test-results.json', JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));
