import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { candidate, work, routeFile, safePath, save } from './common.mjs';
import {commentBrowserProbe} from '../scripts/shared-comments/browser-comment-probe.mjs';
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.xml': 'application/xml', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain', '.pdf': 'application/pdf' };
function serve(req, res) {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    const name = decodeURIComponent(url.pathname);
    if (name === '/api/ask' && req.method === 'POST') {
      req.resume();
      req.on('end', () => {
        const events = [{type:'meta'},{type:'delta',text:'Candidate mock answer: start with a simple weekly budget — café.'},{type:'sources',sources:[{id:'fixture',title:'The Floor',publicUrl:'https://www.lifeeducation.org/floor'}]},{type:'done',warnings:[],offerEscalation:true}];
        const bytes=Buffer.from(events.map(event=>JSON.stringify(event)).join('\n')+'\n');
        const cut=bytes.indexOf(Buffer.from('é'))+1;
        res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store'});
        res.write(bytes.subarray(0,9)); setTimeout(()=>{res.write(bytes.subarray(9,cut));setTimeout(()=>res.end(bytes.subarray(cut)),20);},20);
      }); return;
    }
    if (name.startsWith('/api/')) { res.writeHead(599); res.end('No API available'); return; }
    let relative = null;
    if (name !== '/') {
      const direct = safePath(candidate, name.slice(1));
      if (fs.existsSync(direct) && fs.statSync(direct).isFile()) relative = name.slice(1);
    }
    if (!relative && /^\/[A-Za-z0-9._~\/-]*$/.test(name)) relative = routeFile(candidate, name);
    const status = relative ? 200 : 404;
    const file = safePath(candidate, relative || '404.html');
    res.writeHead(status, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  } catch { res.writeHead(400); res.end(); }
}
const normalize = value => value.replace(/[\u200b\u00ad]/g, '').replace(/\s+/g, ' ').trim();
async function visibleText(page) {
  return page.locator('#root').evaluate(node => {
    const clone = node.cloneNode(true);
    for (const e of clone.querySelectorAll('script,style,template,noscript,svg,[hidden],[aria-hidden=true]')) e.remove();
    return clone.textContent.replace(/[\u200b\u00ad]/g, '').replace(/\s+/g, ' ').trim();
  });
}
async function fillFields(scope, kind) {
  const fields = scope.locator('input,textarea,select');
  for (let i = 0; i < await fields.count(); i++) {
    const field = fields.nth(i);
    if (!await field.isVisible() || !await field.isEnabled()) continue;
    const info = await field.evaluate(el => ({ tag: el.tagName, type: el.type, name: [el.name, el.id, el.placeholder, el.getAttribute('aria-label')].join(' ').toLowerCase(), required: el.required, readonly: el.readOnly, options: el.options ? [...el.options].map(o => ({ value: o.value, disabled: o.disabled })) : [] }));
    if (info.readonly || /honeypot|website|company_url|fax/.test(info.name)) continue;
    if (info.tag === 'SELECT') {
      const option = info.options.find(o => o.value && !o.disabled);
      if (option) await field.selectOption(option.value);
    } else if (info.type === 'checkbox' || info.type === 'radio') {
      if (info.required || /consent|agree|privacy/.test(info.name)) await field.check();
    } else if (['submit', 'reset', 'button', 'hidden', 'file'].includes(info.type)) continue;
    else if (info.type === 'email' || /email/.test(info.name)) await field.fill('candidate@example.invalid');
    else if (info.type === 'tel') await field.fill('2025550100');
    else if (info.type === 'number') await field.fill('18');
    else if (info.tag === 'TEXTAREA' || /question|query|message|comment|prompt/.test(info.name) || kind === 'ask') await field.fill('How can a young person practice making a simple weekly budget?');
    else if (/subject|topic/.test(info.name)) await field.fill('Life education candidate feedback');
    else await field.fill('Candidate Reviewer');
  }
}
async function formTest(page, kind, calls) {
  const isAsk = kind === 'ask';
  const forms = page.locator('main form:visible, [role=main] form:visible');
  let target;
  for (let i = 0; i < await forms.count(); i++) {
    const form = forms.nth(i);
    const text = await form.evaluate(el => [el.textContent, ...[...el.querySelectorAll('input,textarea')].map(n => [n.name,n.id,n.placeholder].join(' '))].join(' '));
    if (isAsk ? /question|ask|search|prompt/i.test(text) : /message|contact|subject/i.test(text)) { target = form; break; }
  }
  if (!target) {
    const field = isAsk ? page.locator('main textarea:visible,main input[type=search]:visible,main input[placeholder*="ask" i]:visible').first() : page.locator('main textarea:visible').first();
    assert(await field.count(), 'No interactive field for ' + kind);
    target = field.locator('xpath=ancestor::form[1]');
    if (!await target.count()) target = page.locator('main').first();
  }
  await fillFields(target, kind);
  const button = target.getByRole('button', { name: isAsk ? /ask|send|submit|search|get answer/i : /send|submit|contact/i }).first();
  const submit = await button.count() ? button : target.locator('button[type=submit]:visible,input[type=submit]:visible').first();
  assert(await submit.count(), 'No submit control for ' + kind);
  const before = calls.length;
  await submit.focus();
  await page.keyboard.press('Enter');
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline && !calls.slice(before).some(c => c.path === '/api/' + kind)) await page.waitForTimeout(50);
  const sent = calls.slice(before).filter(c => c.path === '/api/' + kind);
  assert.equal(sent.length, 1, 'Expected exactly one mocked ' + kind + ' request');
  assert.equal(sent[0].method, 'POST');
  assert(sent[0].body.length > 0, 'Empty mocked request');
  assert(isAsk ? /budget/i.test(sent[0].body) : /candidate|feedback|budget/i.test(sent[0].body), 'Unexpected form serialization');
  await page.waitForFunction(() => !document.querySelector('main [aria-busy=true]'), null, { timeout: 10000 });
  if (isAsk) {
    await page.getByText(/Candidate mock answer:.*café/).first().waitFor({state:'visible',timeout:10000});
    assert.equal(await page.getByRole('link',{name:'The Floor',exact:true}).last().getAttribute('href'),'https://www.lifeeducation.org/floor');
    assert.equal(calls.slice(before).filter(c=>c.path==='/api/ask-escalate').length,0,'Unexpected automatic escalation');
    await page.getByText('Want Will to answer or review this?',{exact:true}).click();
    await page.locator('#escalate-note').fill('Synthetic qualification only');
    await page.getByRole('button',{name:'Send to Will',exact:true}).click();
    await page.getByText('Your question was sent to Will.',{exact:true}).waitFor({state:'visible'});
    const escalation=calls.slice(before).filter(c=>c.path==='/api/ask-escalate');
    assert.equal(escalation.length,1);assert.equal(JSON.parse(escalation[0].body).note,'Synthetic qualification only');
  }
  else await page.getByText(/Your message was accepted for delivery/i).first().waitFor({ state: 'visible', timeout: 10000 });
}
export async function browserTests(report, excludedSlugs) {
  const server = http.createServer(serve);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const base = 'http://127.0.0.1:' + server.address().port;
  let browser;
  const results = [];
  const errors = [];
  const calls = [];
  const commentsEnabled=process.env.VITE_COMMENTS_ENABLED==='true';
  const probe=commentBrowserProbe({base,site:'le',paths:report.map(r=>r.path),enabled:commentsEnabled});
  try {
    browser = await chromium.launch({ headless: true, ...(process.env.LE_CHROME ? {executablePath:process.env.LE_CHROME} : {}), args: ['--disable-background-networking', '--disable-component-update', '--disable-default-apps', '--no-first-run'] });
    async function context(options = {}) {
      const ctx = await browser.newContext({ locale: 'en-US', timezoneId: 'UTC', reducedMotion: 'reduce', serviceWorkers: 'block', ...options });
      await ctx.route('**/*', async route => {
        if(await probe.intercept(route))return;
        const req = route.request();
        const url = new URL(req.url());
        if (url.pathname.startsWith('/api/')) {
          const entry = { path: url.pathname, method: req.method(), body: req.postData() || '' };
          calls.push(entry);
          if (url.origin !== base) { await route.abort('blockedbyclient'); return; }
          if (url.pathname === '/api/ask') { await route.continue(); return; }
          const body = JSON.stringify({v:1,ok:true,outcome:'accepted',subscription:JSON.parse(entry.body || '{}').subscribe === 'yes' ? 'recorded' : 'not_requested'});
          await route.fulfill({status:200,contentType:'application/json',body});
          return;
        }
        if (url.origin !== base) { await route.abort('blockedbyclient'); return; }
        await route.continue();
      });
      return ctx;
    }
    function watch(page) {
      page.on('pageerror', error => errors.push(String(error)));
      page.on('console', message => {
        if (/LE_HYDRATION_FAILURE|hydration failed|did not match|hydrated but|Minified React error #(418|419|421|422|423|425)/i.test(message.text())) errors.push(message.text());
      });
      page.on('response', response => {
        const url = new URL(response.url());
        if (url.origin === base && response.status() >= 400 && response.request().resourceType() !== 'document' && url.pathname !== '/favicon.ico') errors.push(response.status() + ' ' + url.pathname);
      });
    }
    async function visit(page, item, expected = 200, requested = item.path) {
      const before=probe.calls.length;
      const response = await page.goto(base + requested, { waitUntil: 'domcontentloaded' });
      assert.equal(response?.status(), expected, 'Unexpected HTTP status for ' + requested);
      await page.waitForFunction(() => document.documentElement.dataset.leHydrated === 'true' || document.documentElement.dataset.leHydrationError === 'true', null, { timeout: 20000 });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await page.locator('html').getAttribute('data-le-hydration-error'), null, 'Hydration failed at ' + requested);
      const heading = page.locator('#root h1');
      assert.equal(await heading.count(), 1);
      assert(await heading.isVisible(), 'Invisible h1: ' + requested);
      assert.equal(normalize(await heading.textContent()), item.h1, 'Changed heading: ' + requested);
      if (item.path.startsWith('/posts/')) {
        const articleHeading = page.locator('article[data-static-post] header h1');
        assert(await articleHeading.isVisible(), 'PostHero is not visibly rendered');
        assert.equal(await page.locator('article[data-static-post]').count(), 1);
      }
      const scripts = await page.locator('script[src]').evaluateAll(nodes => nodes.map(n => n.src).filter(src => /googletagmanager\.com\/gtag\/js|google-analytics\.com\/analytics\.js/.test(src)));
      assert(scripts.length <= 1, 'Duplicate hydrated analytics');
      await probe.verify(page,item.path,before);
      assert.deepEqual(errors, [], 'Browser errors at ' + requested);
    }
    const nojs = await context({ javaScriptEnabled: false });
    const staticPage = await nojs.newPage();
    for (const item of report) {
      const url = item.path === '/404' ? '/__le_candidate_missing__' : item.path;
      const response = await staticPage.goto(base + url, { waitUntil: 'domcontentloaded' });
      assert.equal(response.status(), item.path === '/404' ? 404 : 200);
      assert.equal(await visibleText(staticPage), item.text, 'Full HTML text differs with JS disabled: ' + item.path);
      assert(await staticPage.locator('#root h1').isVisible(), 'Static h1 hidden: ' + item.path);
      if (item.path.startsWith('/posts/')) assert(await staticPage.locator('article[data-static-post] header h1').isVisible());
    }
    await staticPage.goto(base+'/');
    await staticPage.locator('.guided-explorer a[href="/by-18"]').first().click();
    assert.equal(new URL(staticPage.url()).pathname,'/by-18');
    assert(await staticPage.locator('main h1').isVisible());
    await nojs.close();
    const desktop = await context({ viewport: { width: 1440, height: 1000 } });
    const page = await desktop.newPage();
    watch(page);
    for (const item of report.filter(i => i.path !== '/404')) {
      await visit(page, item);
      const hydrated = await visibleText(page);
      assert(hydrated.includes(item.h1), 'Missing hydrated heading text');
      const staticParagraphs = await page.locator('#root main p, article[data-static-post] p').allTextContents();
      assert(staticParagraphs.every(p => !/loading (post|article)/i.test(p)), 'Placeholder after hydration');
      if (item.path === '/ask') await formTest(page, 'ask', calls);
      if (item.path === '/contact') await formTest(page, 'contact', calls);
      if (item.path === '/posts/what-does-it-mean-to-pass') {
        await page.locator('[data-preset="half"]').waitFor({state:'visible'});
        assert.equal(await page.locator('[data-output="percent"]').textContent(),'50%');
        assert.equal(await page.locator('[data-output="grade"]').textContent(),'F');
        await page.locator('[data-preset="pass"]').click();
        assert.equal(await page.locator('[data-output="percent"]').textContent(),'60%');
        assert.equal(await page.locator('[data-output="grade"]').textContent(),'D');
        const workbook=page.locator('a[href="/grade-tracker/AQR_Q2_Grade_Tracker.xlsx"]').first();
        assert(await workbook.isVisible());
        const downloaded=await page.request.get(base+await workbook.getAttribute('href'));
        assert(downloaded.ok());assert.equal((await downloaded.body()).subarray(0,4).toString('hex'),'504b0304');
      }
      results.push({ route: item.path, hydrated: true, staticTextLength: item.text.length, hydratedTextLength: hydrated.length });
    }
    const missing = report.find(i => i.path === '/404');
    for (const url of ['/__le_candidate_missing__', '/posts/__le_candidate_missing__', '/domains/__le_candidate_missing__', ...excludedSlugs.map(s => '/posts/' + s)]) await visit(page, missing, 404, url);
    if(commentsEnabled){
      const articles=report.filter(r=>r.path.startsWith('/posts/'));
      assert(articles.length>=2,'Insufficient article fixtures');
      const first=articles[0];await visit(page,first);
      const other=await page.locator('a[href^="/posts/"]').filter({visible:true}).evaluateAll((nodes,current)=>nodes.map(n=>n.getAttribute('href')).find(h=>h!==current),first.path);
      assert(articles.some(r=>r.path===other),'No related article navigation target');
      let before=probe.calls.length;
      await page.locator('a[href="'+other+'"]:visible').first().click();
      await page.waitForURL(base+other);await probe.verify(page,other,before);
      before=probe.calls.length;await page.goBack({waitUntil:'load'});await page.waitForURL(base+first.path);
      // Back/forward cache may restore the previously verified panel without fetch.
      await probe.verify(page,first.path,before,{allowCached:true});
    }
    await desktop.close();
    const mobile = await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    const narrow = await mobile.newPage();
    watch(narrow);
    const longest = report.filter(i => i.path.startsWith('/posts/')).sort((a,b) => b.text.length - a.text.length)[0];
    const domain = report.find(i => i.path.startsWith('/domains/'));
    const mobileRoutes = new Set(['/', '/ask', '/contact', '/posts', '/domains', longest.path, domain.path]);
    for (const item of report.filter(i => mobileRoutes.has(i.path))) {
      await visit(narrow, item);
      const overflow = await narrow.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert(overflow <= 2, 'Mobile overflow at ' + item.path + ': ' + overflow);
      await narrow.keyboard.press('Tab');
      assert(await narrow.evaluate(() => document.activeElement && document.activeElement !== document.body), 'Keyboard focus unavailable');
      const menu = narrow.getByRole('button', { name: /menu|navigation/i }).first();
      if (await menu.count() && await menu.isVisible()) {
        const before = await menu.getAttribute('aria-expanded');
        await menu.focus(); await narrow.keyboard.press('Enter');
        if (before !== null) await narrow.waitForFunction(previous => [...document.querySelectorAll('button[aria-expanded]')].some(b => b.getAttribute('aria-expanded') !== previous), before, { timeout: 3000 });
        await narrow.keyboard.press('Escape');
      }
      if (item.path === longest.path) {
        const anchors = narrow.locator('a[href^="#"]');
        for (let i = 0; i < await anchors.count(); i++) {
          const anchor = anchors.nth(i);
          const href = await anchor.getAttribute('href');
          if (!href || href === '#') continue;
          assert(await narrow.evaluate(id => Boolean(document.getElementById(id)), decodeURIComponent(href.slice(1))), 'Hydrated heading fragment missing: ' + href);
        }
        const share = narrow.getByRole('button', { name: /share|copy link/i }).first();
        if (await share.count() && await share.isVisible()) {
          await narrow.evaluate(() => {
            Object.defineProperty(navigator, 'share', { configurable: true, value: async () => { document.documentElement.dataset.leShareTest = 'true'; } });
            Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { document.documentElement.dataset.leShareTest = 'true'; } } });
          });
          await share.focus(); await narrow.keyboard.press('Enter');
          await narrow.waitForTimeout(100);
          assert.deepEqual(errors, []);
        }
      }
    }
    await mobile.close();
    probe.assertNoViolations();
    assert.deepEqual(errors, []);
    assert(calls.some(c => c.path === '/api/ask') && calls.some(c => c.path === '/api/contact'));
    save(path.join(work, 'browser-report.json'), { results, mockedRequests: calls.map(c => ({ path: c.path, method: c.method })), mobileRoutes: [...mobileRoutes], errors });
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
