import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { isStaleChunkOrReactMismatchError } from '../src/lib/bundleRecovery.ts';

test('isStaleChunkOrReactMismatchError detects stale chunk, MIME, and hook mismatch errors', () => {
  assert.equal(
    isStaleChunkOrReactMismatchError(new TypeError('Failed to fetch dynamically imported module: /assets/Foo-abc.js')),
    true
  );
  assert.equal(
    isStaleChunkOrReactMismatchError(new Error('Importing a module script failed.')),
    true
  );
  assert.equal(
    isStaleChunkOrReactMismatchError(
      new Error('Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html".')
    ),
    true
  );
  assert.equal(
    isStaleChunkOrReactMismatchError(new Error("Cannot read properties of null (reading 'useState')")),
    true
  );
  assert.equal(
    isStaleChunkOrReactMismatchError(new Error('ChunkLoadError: Loading chunk 42 failed.')),
    true
  );
  // Regular application/API errors must NOT trigger infinite auto-reloads
  assert.equal(
    isStaleChunkOrReactMismatchError(new Error('Permission denied for restaurant #1')),
    false
  );
  assert.equal(isStaleChunkOrReactMismatchError(null), false);
});

test('production build artifacts exclude chat uploads from SW precache and have zero .transition() calls', () => {
  const distDir = path.resolve(process.cwd(), 'dist');
  const swPath = path.join(distDir, 'sw.js');
  if (!fs.existsSync(swPath)) {
    return;
  }

  const swContent = fs.readFileSync(swPath, 'utf8');
  assert.equal(swContent.includes('assets/aistudio/'), false, 'dist/sw.js must not precache assets/aistudio/*');
  assert.equal(swContent.includes('skipWaiting'), true, 'dist/sw.js must call skipWaiting()');
  assert.equal(swContent.includes('clientsClaim'), true, 'dist/sw.js must call clientsClaim()');
  assert.equal(swContent.includes('cleanupOutdatedCaches'), true, 'dist/sw.js must call cleanupOutdatedCaches()');
  assert.equal(swContent.includes('^\\/assets\\/'), true, 'dist/sw.js must exclude /assets/ from NavigationRoute');
  assert.equal(swContent.includes('^\\/auth\\/'), true, 'dist/sw.js must exclude /auth/ from NavigationRoute');

  const assetsDir = path.join(distDir, 'assets');
  const jsFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
  for (const file of jsFiles) {
    const content = fs.readFileSync(path.join(assetsDir, file), 'utf8');
    assert.equal(
      /\.\s*transition\s*\(/.test(content),
      false,
      `Unexpected .transition() call found in production chunk ${file}`
    );
  }
});
