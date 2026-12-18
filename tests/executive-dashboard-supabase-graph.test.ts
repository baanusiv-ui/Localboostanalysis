import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const forbidden = /(?:^|[\\/])(?:firebase(?:-admin|-tools)?|@firebase)(?:[\\/]|$)|firestore|(?:^|[\\/])src[\\/](?:lib[\\/]api\.ts|lib[\\/]firebase\.ts|App\.tsx|db[\\/]|routes[\\/]master-upgrade\.ts|components[\\/]modules[\\/]MasterDashboardModule\.tsx)/i;

test('standalone Supabase browser entry reaches the Executive Dashboard and no Firebase / legacy API runtime', async () => {
  const { metafile, outputFiles } = await build({
    entryPoints: ['src/supabase-candidate.tsx'], bundle: true, write: false, metafile: true, logLevel: 'silent', outdir: '.exec-graph-check',
    format: 'esm', jsx: 'automatic', platform: 'browser', external: ['@supabase/*'], // runtime deps are installed separately in supabase-runtime/
     define: { 'process.env.NODE_ENV': '"production"' },
  });
  const inputs = Object.keys(metafile.inputs);
  for (const needed of ['src/components/executive/SupabaseExecutiveDashboard.tsx', 'src/components/executive/ExecutiveOverview.tsx', 'src/lib/executivePosExchange.ts', 'src/lib/executiveDashboard.ts', 'src/components/business/SupabaseUnitEconomics.tsx', 'src/lib/unitEconomics.ts'])
    assert.ok(inputs.includes(needed), `${needed} must be wired into the candidate`);
  assert.deepEqual(inputs.filter((p) => forbidden.test(p)), [], 'forbidden module reachable from the candidate entry');
  const text = outputFiles.map((f) => f.text).join('\n');
  assert.doesNotMatch(text, /firebaseapp\.com|firestore\.googleapis|identitytoolkit|securetoken\.googleapis|__firebase/i, 'Firebase endpoints in the bundle');
});

test('standalone Supabase server entry reaches the read-only exchange and no Firebase', async () => {
  const { metafile } = await build({
    entryPoints: ['supabase-runtime/launch.mjs'], bundle: true, write: false, metafile: true, logLevel: 'silent', outdir: '.exec-graph-check',
    format: 'esm', platform: 'node', packages: 'external',
  });
  const inputs = Object.keys(metafile.inputs);
  assert.ok(inputs.some((p) => p.endsWith('pbos-candidate-exchange-router.mjs')));
  assert.deepEqual(inputs.filter((p) => forbidden.test(p)), []);
});
