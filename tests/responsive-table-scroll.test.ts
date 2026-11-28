import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeScreenSize,
  DEFAULT_TABLE_SCROLL_BREAKPOINT,
  resolveScreenBreakpoint,
} from '../src/hooks/useScreenSize';

const ROOT = process.cwd();

function collectTsxFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsxFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.tsx')) {
      results.push(full);
    }
  }
  return results;
}

test('1. useScreenSize breakpoint resolution and conditional table scroll threshold work across viewports', () => {
  assert.equal(DEFAULT_TABLE_SCROLL_BREAKPOINT, 1024);

  const mobile = computeScreenSize(375, 812);
  assert.equal(mobile.breakpoint, 'xs');
  assert.equal(mobile.isMobile, true);
  assert.equal(mobile.isTablet, false);
  assert.equal(mobile.isCompactScreen, true);
  assert.equal(mobile.isDesktop, false);
  assert.equal(mobile.shouldScrollTables, true);

  const tablet = computeScreenSize(768, 1024);
  assert.equal(tablet.breakpoint, 'md');
  assert.equal(tablet.isMobile, false);
  assert.equal(tablet.isTablet, true);
  assert.equal(tablet.isCompactScreen, true);
  assert.equal(tablet.shouldScrollTables, true);

  const edgeCompact = computeScreenSize(1023, 900);
  assert.equal(edgeCompact.shouldScrollTables, true);

  const desktop = computeScreenSize(1024, 900);
  assert.equal(desktop.breakpoint, 'lg');
  assert.equal(desktop.isCompactScreen, false);
  assert.equal(desktop.isDesktop, true);
  assert.equal(desktop.shouldScrollTables, false);

  const wide = computeScreenSize(1440, 900);
  assert.equal(wide.breakpoint, 'xl');
  assert.equal(wide.isWideDesktop, true);
  assert.equal(wide.shouldScrollTables, false);

  assert.equal(resolveScreenBreakpoint(1600), '2xl');

  // Custom breakpoint threshold override
  const customThreshold = computeScreenSize(1200, 900, 1280);
  assert.equal(customThreshold.shouldScrollTables, true);
});

test('2. ResponsiveTableContainer integrates useTableHorizontalScroll and preserves layout integrity', () => {
  const containerSource = fs.readFileSync(
    path.join(ROOT, 'src/components/ResponsiveTableContainer.tsx'),
    'utf8'
  );
  assert.ok(
    containerSource.includes('useTableHorizontalScroll'),
    'ResponsiveTableContainer must use the custom useTableHorizontalScroll hook'
  );
  assert.ok(
    containerSource.includes('overflow-x-auto') && containerSource.includes('overflow-x-visible'),
    'ResponsiveTableContainer must conditionally switch between overflow-x-auto and overflow-x-visible'
  );
  assert.ok(
    containerSource.includes('min-w-0') && containerSource.includes('max-w-full'),
    'ResponsiveTableContainer must enforce min-w-0 and max-w-full to prevent flex/grid layout blowout'
  );
});

test('3. Every data <table> across src/ is wrapped by ResponsiveTableContainer with valid import', () => {
  const tsxFiles = collectTsxFiles(path.join(ROOT, 'src'));
  let totalTablesChecked = 0;

  for (const file of tsxFiles) {
    const content = fs.readFileSync(file, 'utf8');
    if (!content.includes('<table')) continue;

    const rel = path.relative(ROOT, file);
    assert.ok(
      /import\s+\{\s*ResponsiveTableContainer\s*\}\s+from\s+['"][^'"]+ResponsiveTableContainer['"]/.test(
        content
      ),
      `${rel} renders <table> but is missing ResponsiveTableContainer import`
    );

    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].includes('<table')) continue;
      totalTablesChecked++;
      const prevLine = (lines[i - 1] || '').trim();
      assert.ok(
        prevLine.startsWith('<ResponsiveTableContainer'),
        `${rel}:${i + 1} <table> must be directly wrapped by <ResponsiveTableContainer> (found: ${prevLine})`
      );
    }
  }

  assert.ok(totalTablesChecked >= 50, `Expected at least 50 data tables verified, got ${totalTablesChecked}`);
});
