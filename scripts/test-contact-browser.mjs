import assert from 'node:assert/strict';
import { executeContact, fixtureBody, fixtureContact, json, callKeys, providerCalls } from '../test/contact-fixture.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const analytics = 'https://www.googletagmanager.com/gtag/js?id=G-XXC8QNBPH5';

async function journey(browser, origin, config, callback) {
  const context = await browser.newContext({ ...config, serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = [], unexpected = [], api = [];
  let scenario = {};
  page.on('pageerror', error => errors.push(error.message));
  try {
    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.url() === analytics) {
        // This pre-existing site analytics script is replaced with an empty local
        // response. Nothing reaches the analytics service.
        return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      }
      if (url.origin !== origin) {
        unexpected.push('external browser request');
        return route.abort('blockedbyclient');
      }
      if (url.pathname !== '/api/contact') {
        if (url.pathname.startsWith('/api/')) {
          unexpected.push('unexpected local API');
          return route.abort('blockedbyclient');
        }
        return route.continue();
      }
      try {
        assert.equal(request.method(), 'POST');
        const payload = request.postDataJSON();
        const entry = { payload };
        api.push(entry);
        if (scenario.fault === 'abort') return route.abort('failed');
        if (scenario.fault) return route.fulfill({ status: 200, contentType: 'application/json', body: scenario.fault.body });
        entry.result = await executeContact({ body: payload, ...scenario.handler });
        return route.fulfill({ status: entry.result.status, contentType: 'application/json', body: JSON.stringify(entry.result.body) });
      } catch (error) {
        errors.push(String(error));
        return route.abort('failed');
      }
    });
    await page.addInitScript(() => {
      const originalNow = Date.now.bind(Date);
      window.contactTestTimeOffset = 0;
      Date.now = () => originalNow() + window.contactTestTimeOffset;
    });
    const response = await page.goto(origin + '/contact', { waitUntil: 'domcontentloaded' });
    assert.equal(response?.status(), 200);
    await page.locator('#name').waitFor();
    const inputs = {
      name: page.locator('#name'), email: page.locator('#email'),
      subject: page.locator('#subject'), message: page.locator('#message'),
      subscribe: page.locator('input[name="subscribe"]'),
    };
    const status = page.locator('[aria-live="polite"]').filter({ has: page.locator('p') });
    async function fill(consent = false) {
      for (const key of ['name', 'email', 'subject', 'message']) await inputs[key].fill(fixtureBody[key]);
      await inputs.subscribe.setChecked(consent);
    }
    async function retained(consent = false) {
      for (const key of ['name', 'email', 'subject', 'message']) assert.equal(await inputs[key].inputValue(), fixtureBody[key], key);
      assert.equal(await inputs.subscribe.isChecked(), consent);
    }
    async function cleared() {
      for (const key of ['name', 'email', 'subject', 'message']) assert.equal(await inputs[key].inputValue(), '', key);
      assert.equal(await inputs.subscribe.isChecked(), false);
    }
    async function notice(pattern) { await status.getByText(pattern).waitFor(); }
    async function send(name = 'Send note') { await page.getByRole('button', { name, exact: true }).click(); }
    await callback({ page, api, inputs, fill, retained, cleared, notice, send, setScenario: value => { scenario = value; } });
    assert.deepEqual(unexpected, [], 'All browser requests must be local or intercepted analytics');
    assert.deepEqual(errors, [], 'No page or fixture error');
  } finally { await context.close(); }
}

export async function testContactBrowser({ browser, origin }) {
  const checks = [];
  const desktop = { viewport: { width: 1365, height: 900 } };
  const mobile = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

  for (const [label, cfg] of [['desktop', desktop], ['mobile', mobile]]) {
    await journey(browser, origin, cfg, async ({ fill, send, notice, cleared, api }) => {
      await fill(); await send(); await notice(/accepted for delivery/); await cleared();
      assert.equal(api.length, 1);
      assert.match(api[0].payload.idempotencyKey, uuid);
      const r = api[0].result;
      assert.ok(r.calls.filter(c => c.key === 'kv').length >= 1);
      assert.deepEqual(callKeys(r), ['email']);
      assert.equal(providerCalls(r)[0].idempotencyKey, api[0].payload.idempotencyKey);
    });
    checks.push(label + ': real-handler successful submission');
    await journey(browser, origin, cfg, async ({ fill, send, notice, cleared, api }) => {
      await fill(true); await send(); await notice(/newsletter preference was processed/); await cleared();
      assert.deepEqual(callKeys(api[0].result), ['email', 'lookup', 'create']);
    });
    checks.push(label + ': opt-in processed after receipt');
    await journey(browser, origin, cfg, async ({ setScenario, fill, send, notice, cleared, api }) => {
      setScenario({ handler: { responses: { lookup: () => json({ id: fixtureContact, unsubscribed: true }) } } });
      await fill(true); await send(); await notice(/newsletter preference was processed/); await cleared();
      assert.deepEqual(callKeys(api[0].result), ['email', 'lookup']);
    });
    checks.push(label + ': existing opt-out preserved');
    await journey(browser, origin, cfg, async ({ setScenario, fill, send, notice, cleared, api, page }) => {
      setScenario({ handler: { env: { RESEND_LE_SEGMENT_ID: undefined } } });
      await fill(true); await send(); await notice(/newsletter preference could not be confirmed/); await cleared();
      assert.deepEqual(callKeys(api[0].result), ['email']);
      assert.equal(await page.getByRole('button', { name: 'Retry same message' }).count(), 0);
    });
    checks.push(label + ': partial acceptance clears form without resend prompt');
  }

  for (const [label, fault] of [
    ['empty 200', { body: '' }], ['HTML 200', { body: '<html>OK</html>' }],
    ['false 200', { body: '{"ok":false}' }],
    ['contradictory 200', { body: '{"v":1,"ok":true,"outcome":"rejected_before_send","subscription":"not_attempted"}' }],
    ['old unversioned 200', { body: '{"ok":true,"subscribed":false}' }],
    ['aborted response', 'abort'],
  ]) {
    await journey(browser, origin, desktop, async ({ setScenario, fill, send, notice, retained, api, inputs }) => {
      setScenario({ fault }); await fill(); await send(); await notice(/could not confirm/); await retained();
      assert.equal(api.length, 1);
      assert.equal(await inputs.message.isDisabled(), true);
    });
    checks.push('transport fault: ' + label);
  }

  await journey(browser, origin, desktop, async ({ setScenario, fill, send, notice, retained, cleared, api, page }) => {
    setScenario({ handler: { responses: { email: () => { throw new Error('synthetic timeout'); } } } });
    await fill(true); await send(); await notice(/could not confirm/); await retained(true);
    assert.equal(api.length, 1);
    setScenario({ handler: { responses: { kv: () => json({ result: [100, 3600000] }) } } });
    await send('Retry same message'); await notice(/earlier message may still/); await retained(true);
    assert.equal(api.length, 2);
    assert.deepEqual(callKeys(api[1].result), []);
    await page.evaluate(() => { window.contactTestTimeOffset = 60000; });
    setScenario({}); await send('Retry same message'); await notice(/accepted for delivery/); await cleared();
    assert.equal(api.length, 3);
    assert.deepEqual(api[0].payload, api[1].payload);
    assert.deepEqual(api[0].payload, api[2].payload);
    assert.equal(providerCalls(api[0].result)[0].raw, providerCalls(api[2].result)[0].raw);
    assert.equal(providerCalls(api[0].result)[0].idempotencyKey, providerCalls(api[2].result)[0].idempotencyKey);
  });
  checks.push('same-key retry after timeout and 429, frozen consent and exact email bytes');

  await journey(browser, origin, desktop, async ({ fill, notice, page, api }) => {
    await fill();
    await page.locator('form').evaluate(form => { form.requestSubmit(); form.requestSubmit(); });
    await notice(/accepted for delivery/);
    assert.equal(api.length, 1);
  });
  checks.push('same-tick double-submit sends one API request');

  for (const kind of ['concurrent_idempotent_requests', 'invalid_idempotent_request']) {
    await journey(browser, origin, desktop, async ({ setScenario, fill, send, notice, retained, page, api, inputs }) => {
      setScenario({ handler: { responses: { email: () => json({ name: kind }, 409) } } });
      await fill(); await send(); await notice(kind.startsWith('concurrent') ? /could not confirm/ : /earlier message may still/); await retained();
      assert.equal(await inputs.message.isDisabled(), true);
      assert.equal(await page.getByRole('button', { name: 'Retry same message' }).isDisabled(), kind.startsWith('invalid'));
      page.once('dialog', dialog => dialog.dismiss());
      await page.getByRole('button', { name: 'Edit and send as a new message' }).click();
      assert.equal(await inputs.message.isDisabled(), true);
      page.once('dialog', dialog => dialog.accept());
      await page.getByRole('button', { name: 'Edit and send as a new message' }).click();
      assert.equal(await inputs.message.isDisabled(), false);
      await inputs.message.fill('Edited deliberate new message');
      setScenario({}); await send(); await notice(/accepted for delivery/);
      assert.notEqual(api[0].payload.idempotencyKey, api[1].payload.idempotencyKey);
    });
    checks.push('explicit new-attempt confirmation: ' + kind);
  }

  await journey(browser, origin, desktop, async ({ setScenario, fill, send, notice, api, page }) => {
    setScenario({ fault: 'abort' }); await fill(); await send(); await notice(/could not confirm/);
    await page.evaluate(() => { window.contactTestTimeOffset = 23 * 3600000 + 1; });
    await send('Retry same message'); await notice(/safe same-attempt retry is no longer available/);
    assert.equal(api.length, 1);
    assert.equal(await page.getByRole('button', { name: 'Retry same message' }).isDisabled(), true);
    await page.reload();
    await page.getByRole('button', { name: 'Send note' }).waitFor();
    assert.equal(api.length, 1, 'Reload must not retry a prior request');
  });
  checks.push('23-hour replay boundary and reload do not silently resend');
  console.log(`Contact browser regression: ${checks.length} checks passed`);
  return { checks };
}
