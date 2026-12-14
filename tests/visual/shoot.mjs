// Screenshots and audits every PBOS route in the UI preview.
// Usage: node tests/visual/shoot.mjs <outDir> [--axe path/to/axe.min.js] [--only section:tab,...]
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import * as fx from './fixtures.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const args = process.argv.slice(2);
const out = args[0] || 'ui-shots';
const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null);
const axe = opt('--axe') ? readFileSync(opt('--axe'), 'utf8') : null;
const only = opt('--only')?.split(',');
const BASE = process.env.PREVIEW_URL || 'http://localhost:4173';
const VIEWPORTS = { mobile: [390, 844], tablet: [820, 1180], desktop: [1440, 900] };
mkdirSync(out, { recursive: true });

export async function stubApi(page) {
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.route(/\/api\//, (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/v1/auth/me') return json(fx.me);
    if (/^\/api\/v1\/restaurants\/\d+\/workspace$/.test(url.pathname)) return json(fx.workspace);
    if (/^\/api\/v1\/restaurants\/\d+\/google\/connection-status$/.test(url.pathname)) return json(fx.gmbStatus);
    if (/^\/api\/v1\/restaurants\/\d+\/master\/dashboard$/.test(url.pathname)) return json(fx.dashboard);
    return json({ error: 'UI preview: this data source is not connected.' }, 503);
  });
}

const browser = await chromium.launch();
const report = [];
for (const theme of (opt('--themes') || 'light').split(',')) {
  for (const vp of (opt('--viewports') || 'mobile').split(',')) {
    const [width, height] = VIEWPORTS[vp];
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: vp !== 'desktop', isMobile: vp === 'mobile', reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.addInitScript((t) => localStorage.setItem('paanagam_intelligence_theme', t), theme);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await stubApi(page);
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Quick jump|Search/ }).first().waitFor({ timeout: 60000 });
    const routes = await page.evaluate(async () => {
      const m = await import('/src/config/navigation.ts');
      return m.NAV_SECTIONS.flatMap((s) => s.subTabs.map((t) => ({ section: s.id, tab: t.id, sectionLabel: s.label, tabLabel: t.label })));
    });
    for (const r of routes) {
      const id = `${r.section}:${r.tab}`;
      if (only && !only.includes(id)) continue;
      errors.length = 0;
      // Navigate through the command palette: the same path a user takes.
      await page.keyboard.press('Control+k');
      const dialog = page.getByRole('dialog').last();
      const input = dialog.locator('input').first();
      await input.fill(r.tabLabel);
      const hit = dialog.locator('button, [role="option"]').filter({ hasText: r.tabLabel }).filter({ hasText: r.sectionLabel }).first();
      try { await hit.click({ timeout: 3000 }); } catch { report.push({ id, vp, theme, unreachable: true }); await page.keyboard.press('Escape'); continue; }
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(350);
      const metrics = await page.evaluate((touch) => {
        const de = document.documentElement;
        const vis = (e) => { const b = e.getBoundingClientRect(); const s = getComputedStyle(e); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden'; };
        const main = document.querySelector('main');
        const small = [...main.querySelectorAll('button, a[href], select, input:not([type=hidden]), [role=button], [role=tab]')]
          .filter(vis).filter((e) => !(e.matches('input[type=checkbox], input[type=radio]') && e.closest('label')))
          .filter((e) => { const b = e.getBoundingClientRect(); return b.height < 43.5 || b.width < 24; });
        const wide = [...main.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > de.clientWidth + 1 && !e.closest('[data-responsive-table], .overflow-x-auto')).length;
        const tiny = [...main.querySelectorAll('*')].filter((e) => vis(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 11).length;
        return { overflowX: de.scrollWidth - de.clientWidth, smallTargets: touch ? small.length : 0, smallSample: touch ? small.slice(0, 4).map((e) => `${e.tagName} ${e.getBoundingClientRect().width | 0}x${e.getBoundingClientRect().height | 0} ${e.textContent.trim().slice(0, 30)} .${String(e.className).slice(0, 80)}`) : [], clipped: wide, tinyText: tiny, height: de.scrollHeight, text: main.innerText.length };
      }, vp !== 'desktop');
      let violations = [];
      if (axe) {
        await page.addScriptTag({ content: axe });
        violations = await page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] })).violations.map((v) => ({ id: v.id, n: v.nodes.length, sample: v.nodes[0]?.target.join(' '), detail: v.id === 'color-contrast' ? v.nodes.slice(0, 2).map((n) => [n.any[0]?.data?.fgColor, n.any[0]?.data?.bgColor, n.html.slice(0, 160)].join(' | ')) : undefined })));
      }
      await page.screenshot({ path: `${out}/${r.section}--${r.tab}--${vp}-${theme}.png`, fullPage: true });
      report.push({ id, vp, theme, ...metrics, violations, errors: [...errors] });
    }
    await context.close();
  }
}
await browser.close();
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 1));
for (const r of report) console.log(r.id.padEnd(50), r.vp, r.theme, r.unreachable ? 'UNREACHABLE' : `ovf=${r.overflowX} small=${r.smallTargets} tiny=${r.tinyText} axe=${r.violations.map((v) => `${v.id}:${v.n}`).join(',') || '-'}${r.errors.length ? ' ERR ' + r.errors[0].slice(0, 80) : ''}`);
