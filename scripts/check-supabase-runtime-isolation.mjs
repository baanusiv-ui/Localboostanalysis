// Verify the independent Supabase entry points do not pull legacy Firebase
// code into their dependency graphs. This is a candidate isolation check, not
// proof that every legacy PBOS business feature has been migrated.
import { build } from 'esbuild';
import assert from 'node:assert/strict';

const forbidden = /(?:^|[\\/])(?:firebase(?:-admin|-tools)?|@firebase)(?:[\\/]|$)|(?:^|[\\/])(?:firebase-admin|firebase|firestore-rest|pbos-firestore-store)\.[cm]?[jt]sx?$/i;
const entries = [
  { label: 'browser', entryPoints: ['src/supabase-candidate.tsx'], platform: 'browser' },
  { label: 'server', entryPoints: ['supabase-runtime/launch.mjs'], platform: 'node' },
];
for (const { label, ...options } of entries) {
  const { metafile } = await build({
    ...options,
    bundle: true,
    write: false,
    metafile: true,
    logLevel: 'silent',
    outdir: '.candidate-graph-check',
    format: 'esm',
    jsx: 'automatic',
    packages: label === 'server' ? 'external' : 'bundle',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const paths = [
    ...Object.keys(metafile.inputs),
    ...Object.values(metafile.inputs).flatMap(input =>
      input.imports.map(item => item.path)),
    ...Object.values(metafile.outputs).flatMap(output =>
      output.imports.map(item => item.path)),
  ];
  assert.equal(paths.filter(path => forbidden.test(path)).length, 0,
    label + ' candidate includes a legacy Firebase dependency');
  console.log(label + ' Supabase entry dependency graph: PASS (' +
    Object.keys(metafile.inputs).length + ' inputs checked)');
}

import {readFileSync} from 'node:fs';
for (const lock of ['package-lock.json', 'supabase-runtime/package-lock.json']) {
  const packages = JSON.parse(readFileSync(lock, 'utf8')).packages;
  for (const [name, metadata] of Object.entries(packages)) {
    assert.doesNotMatch(name + ' ' + metadata.resolved, /firebase|firestore|firestorm/i, lock + ' contains a retired package');
  }
}
