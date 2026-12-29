import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { chromium } from 'playwright-core';
import { createReport, scanState as auditState, scanDisclosures, finishReport } from './quality-contract.mjs';
import { testContactBrowser } from './test-contact-browser.mjs';
import { testGradeTrackerBrowser } from './test-grade-tracker-browser.mjs';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');
const routes = JSON.parse(readFileSync(join(root, 'scripts/quality-routes.json'), 'utf8'));
const baselinePath = join(root, 'scripts/quality-baseline.json');
const mode = process.argv[2] || '--check';
const output = join(root, 'quality-report.json');
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const initial = [...html.matchAll(/<(?:script|link)\b[^>]+(?:src|href)="(\/assets\/[^\"]+\.(?:js|css))"/g)]
  .map(([, asset]) => asset);
assert.ok(initial.some((asset) => asset.endsWith('.js')), 'Missing initial JavaScript');
const sizes = Object.fromEntries(['js', 'css'].map((type) => [type, initial.filter((asset) => asset.endsWith(`.${type}`))
  .reduce((sum, asset) => sum + statSync(join(dist, asset)).size, 0)]));
const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  return entry.isDirectory() ? files(path) : [path];
});
const images = files(dist).filter((path) => /\.(avif|gif|jpe?g|png|webp)$/i.test(path));
sizes.images = images.reduce((sum, path) => sum + statSync(path).size, 0);
sizes.largestImage = Math.max(0, ...images.map((path) => statSync(path).size));
sizes.imageCount = images.length;

if (mode === '--record') {
  writeFileSync(baselinePath, `${JSON.stringify({ recorded: new Date().toISOString().slice(0, 10), sizes }, null, 2)}\n`);
  console.log(`Recorded built-asset baseline: ${JSON.stringify(sizes)}`);
  process.exit(0);
}
assert.equal(mode, '--check', 'Use --record or --check');
const baseline = JSON.parse(readFileSync(baselinePath, 'utf8')).sizes;
for (const [type, allowance] of [['js', 32768], ['css', 16384], ['largestImage', 131072]]) {
  const limit = Math.ceil(baseline[type] * 1.25 + allowance);
  assert.ok(sizes[type] <= limit, `${type}: ${sizes[type]} bytes exceeds baseline ${baseline[type]} + 25% + ${allowance} bytes`);
}

// Total image bytes across every route naturally grow as posts are published.
// Normalize the historical budget by image count, leaving the per-file maximum
// above intact; report the aggregate rather than confusing it with page weight.
assert.ok(baseline.imageCount > 0 && sizes.imageCount > 0, 'Image count missing');
const normalizedImageBudget = Math.ceil(baseline.images / baseline.imageCount * sizes.imageCount * 1.25 + 1048576);
assert.ok(sizes.images <= normalizedImageBudget,
  `Images: ${sizes.images} bytes for ${sizes.imageCount} files exceeds count-adjusted baseline budget ${normalizedImageBudget}`);

const origin = 'http://127.0.0.1:4173';
const server = spawn('npm', ['run', 'preview', '--', '--host', '127.0.0.1', '--port', '4173', '--strictPort'],
  { cwd: root, stdio: 'pipe', detached: true });
let serverError = '';
server.stderr.on('data', (part) => { serverError += part; });
const axeSource = readFileSync(join(root, 'node_modules/axe-core/axe.min.js'), 'utf8');
const failures = [];
const report = createReport({root, site: JSON.parse(readFileSync(join(root, 'package.json'))).name, sizes, failures, coverage: 'configured desktop and representative mobile routes'});
const scanState = (page, label, state) => auditState(page, label, state, failures);
try {
  let ready = false;
  for (let attempt = 0; attempt < 50; attempt++) {
    if (server.exitCode !== null) throw new Error(`Preview exited: ${serverError}`);
    try { if ((await fetch(origin)).ok) { ready = true; break; } } catch { /* wait for preview */ }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.ok(ready, `Preview did not start: ${serverError}`);
  const browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    headless: true, args: ['--no-sandbox'],
  });
  try {
    for (const path of routes) {
      const page = await browser.newPage({ viewport: { width: 1365, height: 900 } });
      try {
        await page.addInitScript(() => {
          window.__quality = { lcp: 0, cls: 0 };
          new PerformanceObserver((list) => { for (const entry of list.getEntries()) window.__quality.lcp = entry.startTime; })
            .observe({ type: 'largest-contentful-paint', buffered: true });
          new PerformanceObserver((list) => { for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__quality.cls += entry.value; })
            .observe({ type: 'layout-shift', buffered: true });
        });
        const response = await page.goto(`${origin}${path}`, { waitUntil: 'networkidle', timeout: 30000 });
        assert.equal(response?.status(), 200, `${path}: route failed`);
        await page.locator('main').first().waitFor();
        await page.addScriptTag({ content: axeSource });
        const initial = await scanState(page, path, 'initial');
        const metrics = await page.evaluate(() => {
          const nav = performance.getEntriesByType('navigation')[0];
          const paints = performance.getEntriesByType('paint');
          return {
            ttfbMs: Math.round(nav.responseStart),
            domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd),
            fcpMs: Math.round(paints.find((entry) => entry.name === 'first-contentful-paint')?.startTime || 0),
            lcpMs: Math.round(window.__quality.lcp),
            cls: Number(window.__quality.cls.toFixed(3)),
            resourceCount: performance.getEntriesByType('resource').length,
          };
        });
        const landmarks = await page.locator('main').count();
        const headings = await page.locator('h1').count();
        if (landmarks !== 1 || headings !== 1) failures.push(`${path}: expected one main and one h1 (got ${landmarks}, ${headings})`);
        await page.keyboard.press('Tab');
        await page.waitForTimeout(300); // Let the skip-link focus animation finish.
        const keyboard = await page.evaluate(() => {
          const el = document.activeElement;
          const rect = el?.getBoundingClientRect();
          return { label: el?.textContent?.trim().slice(0, 80), visible: Boolean(rect && rect.width && rect.height && rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight && rect.left < innerWidth && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).opacity !== '0') };
        });
        if (!keyboard.visible) failures.push(`${path}: first keyboard target is not visible`);
        const violations = initial.violations;
        const states = [initial, ...await scanDisclosures(page, path, failures)];
        report.routes.push({ path, viewport: 'desktop', metrics, keyboard, violations, incomplete: initial.incomplete, states });
        console.log(`${path}: axe ${violations.length} violations, FCP ${metrics.fcpMs}ms, LCP ${metrics.lcpMs}ms, CLS ${metrics.cls}`);
      } catch (error) { failures.push(`${path}: ${error.message}`); }
      finally { await page.close(); }
    }
    // Mobile regression: check real 390px viewport, not a resized desktop screenshot.
    const mobileRoutes = ['/', '/why', '/floor', '/by-18', '/domains', '/posts', '/posts/seven-years-to-build-a-different-way', '/posts/why-section-is-live', '/ask', '/contact'];
    for (const path of mobileRoutes) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      try {
        const response = await page.goto(`${origin}${path}`, { waitUntil: 'networkidle', timeout: 30000 });
        assert.equal(response?.status(), 200, `${path}: mobile route failed`);
        await page.locator('main').first().waitFor();
        await page.addScriptTag({content: axeSource});
        const states = [await scanState(page, path + ' mobile', 'initial')];
        const state = await page.evaluate(() => ({
          viewport: window.innerWidth,
          documentWidth: document.documentElement.scrollWidth,
          mainWidth: document.querySelector('main')?.getBoundingClientRect().width,
          headings: [...document.querySelectorAll('h1')].map((element) => element.textContent?.trim()),
          brokenImages: [...document.querySelectorAll('main img')].filter((image) => image.complete && image.naturalWidth === 0).map((image) => image.getAttribute('src')),
        }));
        if (state.documentWidth > state.viewport + 2) failures.push(`${path}: mobile horizontal overflow ${state.documentWidth}px > ${state.viewport}px`);
        if (state.brokenImages.length) failures.push(`${path}: mobile broken images: ${state.brokenImages.join(', ')}`);
        if (state.headings.length !== 1) failures.push(`${path}: mobile expected one h1, got ${state.headings.length}`);
        if (path === '/') {
          const start = page.getByRole('navigation', { name: 'Start exploring LifeEducation' });
          for (const label of ['Start with By 18', 'The formal Floor', 'Explore the 10 Domains']) {
            if (!(await start.getByRole('link', { name: label }).count())) failures.push('Home: missing framework entry ' + label);
          }
        }
        const menu = page.getByRole('button', { name: 'Explore site' });
        if (!(await menu.isVisible())) failures.push(`${path}: mobile menu is not visible`);
        else {
          if (await menu.getAttribute('aria-expanded') !== 'false') failures.push(`${path}: mobile menu not initially collapsed`);
          await menu.click();
          const expanded = page.getByRole('button', { name: 'Close menu' });
          if (await expanded.getAttribute('aria-expanded') !== 'true') failures.push(`${path}: mobile menu did not expand`);
          if (!(await page.locator('#site-nav-mobile-links').getByRole('link', { name: 'By 18' }).isVisible())) failures.push(`${path}: By 18 unavailable in mobile menu`);
          states.push(await scanState(page, path + ' mobile', 'compact-nav-open'));
          await expanded.click();
        }
        if (path === '/posts') {
          const search = page.getByRole('textbox', { name: 'Search posts' });
          await search.fill('zzzz-reader-journey-no-match');
          if (!(await page.getByRole('status').getByText('No posts match those filters.').isVisible())) failures.push('Archive: missing zero-result guidance');
          await page.getByRole('button', { name: 'Clear filters and show all posts' }).click();
          if (await search.inputValue()) failures.push('Archive: clear filters left query text');
        }

        states.push(...await scanDisclosures(page, path + ' mobile', failures));
        report.routes.push({ path, viewport: '390px mobile', state, states });
        console.log(`${path}: mobile width ${state.documentWidth}/${state.viewport}px, images ${state.brokenImages.length} broken`);
      } catch (error) { failures.push(`${path}: mobile ${error.message}`); }
      finally { await page.close(); }
    }
    try { report.contact = await testContactBrowser({ browser, origin }); }
    catch (error) { failures.push('Contact regression: ' + error.stack); }
    try { report.gradeTracker = await testGradeTrackerBrowser({ browser, origin, axeSource }); }
    catch (error) { failures.push('Grade tracker regression: ' + error.stack); }
  } finally { await browser.close(); }
} catch (error) {
  failures.push(`Audit infrastructure: ${error.message}`);
  throw error;
} finally {
  try { process.kill(-server.pid); } catch { /* preview already exited */ }
  finishReport(report, routes.length + 10);
  writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
}
if (failures.length) { console.error(failures.join('\n')); process.exitCode = 1; }
else if (report.status === 'PASS') console.log('Accessibility and built-asset regression checks passed. Review timing trends and manual checklist in docs/quality-baseline.md.');
