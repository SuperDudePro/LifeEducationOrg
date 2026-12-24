import assert from 'node:assert/strict';
import { test } from 'node:test';
import { executeContact, fixtureBody, fixtureEmail, fixtureKey, fixtureContact, fixtureSegment, json, callKeys, providerCalls } from './contact-fixture.mjs';

const submit = (options = {}) => executeContact({ ...options, body: { ...fixtureBody, ...options.body } });
const optIn = { subscribe: 'yes' };
const accepted = (result, subscription = 'not_requested') => {
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { v: 1, ok: true, outcome: 'accepted', subscription });
};
const rejected = (result, status, code) => {
  assert.equal(result.status, status);
  assert.equal(result.body.v, 1);
  assert.equal(result.body.ok, false);
  assert.equal(result.body.outcome, 'rejected_before_send');
  assert.equal(result.body.subscription, 'not_attempted');
  if (code) assert.equal(result.body.code, code);
};
const unknown = (result, status, code) => {
  assert.equal(result.status, status);
  assert.equal(result.body.v, 1);
  assert.equal(result.body.ok, false);
  assert.equal(result.body.outcome, 'delivery_acceptance_unknown');
  assert.equal(result.body.subscription, 'not_attempted');
  if (code) assert.equal(result.body.code, code);
  assert.deepEqual(callKeys(result), ['email']);
};
const partial = result => {
  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true);
  assert.equal(result.body.outcome, 'accepted_subscription_unconfirmed');
  assert.equal(result.body.subscription, 'unconfirmed');
  assert.ok(result.body.warning);
};

test('T01: receipt required, production KV canary, no subscription without consent', async () => {
  const r = await submit();
  accepted(r);
  const kv = r.calls.filter(c => c.key === 'kv');
  assert.equal(kv.length, 2);
  assert.ok(kv.some(c => c.parsed[3] === 'rate:le:contact:ip:192.0.2.1' && c.parsed[4] === '3600000'));
  assert.ok(kv.some(c => c.parsed[3] === `rate:le:contact:email:${fixtureEmail}` && c.parsed[4] === '86400000'));
  assert.deepEqual(callKeys(r), ['email']);
  assert.equal(providerCalls(r)[0].idempotencyKey, fixtureKey);
  assert.equal(r.body.id, undefined);
});
test('legacy browser missing key: send without idempotency header, no false 2xx', async () => {
  const r = await submit({ body: { idempotencyKey: undefined } });
  accepted(r);
  assert.equal(providerCalls(r)[0].idempotencyKey, null);
  unknown(await submit({ body: { idempotencyKey: undefined }, responses: { email: () => json({}) } }), 502);
});
test('T02: new contact lookup then creation; do not force global opt-out flag', async () => {
  const r = await submit({ body: optIn });
  accepted(r, 'recorded');
  assert.deepEqual(callKeys(r), ['email', 'lookup', 'create']);
  assert.deepEqual(providerCalls(r)[2].parsed, { email: fixtureEmail, first_name: fixtureBody.name, segments: [{ id: fixtureSegment }] });
});
test('T03: opted-out existing contact no writes, identical public result as active contact', async () => {
  const a = await submit({ body: optIn, responses: { lookup: () => json({ id: fixtureContact, unsubscribed: true }) } });
  const b = await submit({ body: optIn, responses: { lookup: () => json({ id: fixtureContact, unsubscribed: false }) } });
  accepted(a, 'recorded'); accepted(b, 'recorded');
  assert.deepEqual(a.body, b.body);
  assert.deepEqual(callKeys(a), ['email', 'lookup']);
  assert.deepEqual(callKeys(b), ['email', 'lookup', 'segment']);
});
test('T04: all subscription failures leave email accepted and return partial', async () => {
  for (const options of [
    { env: { RESEND_LE_SEGMENT_ID: undefined } },
    { responses: { lookup: () => json({}, 500) } },
    { responses: { lookup: () => json({ id: fixtureContact }) } },
    { responses: { lookup: () => { throw new Error('fixture timeout'); } } },
    { responses: { create: () => json({}, 409) } },
    { responses: { create: () => json({}) } },
    { responses: { lookup: () => json({ id: fixtureContact, unsubscribed: false }), segment: () => json({}, 404) } },
    { responses: { lookup: () => json({ id: fixtureContact, unsubscribed: false }), segment: () => json({ id: fixtureContact }) } },
  ]) {
    const r = await submit({ body: optIn, ...options }); partial(r);
    assert.equal(callKeys(r).filter(k => k === 'email').length, 1);
  }
});
test('T05: malformed email receipts block all subscription work', async () => {
  for (const email of [
    () => json({}), () => json({ id: '' }), () => json({ id: '   ' }), () => json({ id: 123 }),
    () => new Response('<html>OK</html>', { status: 200 }), () => json({ ok: false }),
    () => json({ id: 'receipt', ok: false }),
    () => json({ id: 'receipt', error: { name: 'application_error' } }),
    () => json({ id: 'receipt', name: 'application_error', message: 'failure' }),
    () => json({ id: 'receipt', statusCode: 500 }),
    () => json({ id: 'receipt', success: false }),
  ]) unknown(await submit({ body: optIn, responses: { email } }), 502);
});
test('contradictory subscription receipts do not confirm preference or initiate dependent writes', async () => {
  const lookup = await submit({ body: optIn, responses: { lookup: () => json({ id: fixtureContact, unsubscribed: false, ok: false }) } });
  partial(lookup);
  assert.deepEqual(callKeys(lookup), ['email', 'lookup']);
  const created = await submit({ body: optIn, responses: { create: () => json({ id: fixtureContact, error: 'failure' }) } });
  partial(created);
  const segment = await submit({ body: optIn, responses: {
    lookup: () => json({ id: fixtureContact, unsubscribed: false }),
    segment: () => json({ id: fixtureSegment, name: 'application_error' }),
  } });
  partial(segment);
});
test('T07: manual retry deterministic normalized byte-identical email and same key', async () => {
  const first = await submit({ body: optIn, responses: { email: () => { throw new Error('fixture interruption'); } } });
  unknown(first, 504);
  const second = await submit({ body: optIn });
  accepted(second, 'recorded');
  assert.equal(providerCalls(first)[0].raw, providerCalls(second)[0].raw);
  assert.equal(providerCalls(first)[0].idempotencyKey, providerCalls(second)[0].idempotencyKey);
  assert.deepEqual(callKeys(second), ['email', 'lookup', 'create']);
  const normalized = await submit({ body: { name: '  Fixture visitor ', email: ' VISITOR+TAG@EXAMPLE.INVALID ', subject: ' Fixture subject ', message: ' Synthetic message canary ' } });
  assert.equal(providerCalls(normalized)[0].raw, providerCalls(second)[0].raw);
});
test('T08: concurrent, conflicting and unknown 409 differentiated, no retry internally', async () => {
  for (const [name, state] of [['concurrent_idempotent_requests', 'in_progress'], ['unrecognized', 'provider_unavailable']]) {
    unknown(await submit({ body: optIn, responses: { email: () => json({ name }, 409) } }), 409, state);
  }
  const conflict = await submit({ body: optIn, responses: { email: () => json({ name: 'invalid_idempotent_request' }, 409) } });
  rejected(conflict, 409, 'idempotency_conflict');
  assert.deepEqual(callKeys(conflict), ['email']);
});
test('T09: method/origin/size/key/validation/rate/backend/config all fail closed', async () => {
  for (const [options, status] of [
    [{ method: 'GET' }, 405],
    [{ headers: { origin: 'https://unrelated.invalid' } }, 403],
    [{ body: { message: 'x'.repeat(9000) } }, 413],
    [{ body: { idempotencyKey: 'malformed\r\nheader' } }, 400],
    [{ body: { idempotencyKey: null } }, 400],
    [{ body: { email: 'invalid' } }, 400],
    [{ body: { message: '' } }, 400],
    [{ responses: { kv: () => json({ result: [100, 3600000] }) } }, 429],
    [{ responses: { kv: () => json({}, 500) } }, 503],
    [{ responses: { kv: () => { throw new Error('fixture network'); } } }, 503],
    [{ env: { RESEND_API_KEY: undefined } }, 503],
  ]) {
    const r = await submit(options);
    rejected(r, status);
    assert.deepEqual(callKeys(r), []);
  }
});
test('T09: honeypot exact response parity, no dependency calls even with opt-in', async () => {
  for (const subscribe of ['yes', 'no']) {
    const bot = await submit({ body: { subscribe, website: 'bot' } });
    const human = await submit({ body: { subscribe } });
    assert.deepEqual(bot.body, human.body);
    assert.deepEqual(bot.calls, []);
  }
});
test('T10: classified and raw provider error bodies never logged or echoed', async () => {
  const privateData = `${fixtureBody.message} ${fixtureEmail} ${fixtureKey} secret-canary`;
  for (const status of [422, 500]) {
    const r = await submit({ responses: { email: () => json({ name: 'validation_error', message: privateData, id: 'fixture-receipt-canary' }, status) } });
    if (status === 422) rejected(r, 502, 'provider_rejected');
    else unknown(r, 502);
    const external = JSON.stringify([r.logs, r.body]);
    for (const token of [fixtureBody.message, fixtureEmail, fixtureKey, 'secret-canary', 'fixture-receipt-canary']) assert.ok(!external.includes(token));
    assert.ok(external.includes('validation_error'));
  }
  const r = await submit({ responses: { email: () => new Response(privateData, { status: 500 }) } });
  unknown(r, 502);
  assert.ok(!JSON.stringify(r.logs).includes(privateData));
});


test('malformed limiter replies fail closed; denied IP never charges email quota', async () => {
  for (const payload of [{result:[null,100]}, {result:[false,100]}, {result:['1',100]}, {result:[0,100]}, {result:[1,-1]}, {result:[1]}, {result:[1,100],error:'fixture'}, {result:[1,1.2]}]) {
    const r = await submit({responses:{kv:()=>json(payload)}});
    rejected(r,503,'rate_unavailable');
    assert.equal(r.calls.length,1);
    assert.deepEqual(callKeys(r),[]);
  }
  const denied=await submit({responses:{kv:()=>json({result:[99,100]})}});
  rejected(denied,429,'rate_limited');
  assert.equal(denied.calls.length,1);
  assert.match(denied.calls[0].parsed[3],/:ip:/);
  const invalid=await submit({body:{email:'invalid'}});
  rejected(invalid,400,'validation_error');
  assert.deepEqual(invalid.calls,[]);
});

test('provider deadline remains active after response headers', async () => {
  const originalFetch=globalThis.fetch;
  try {
    const {fetchWithTimeout}=await import('../api/_security.mjs');
    globalThis.fetch=async (_url, options)=> {
      assert.equal(options.redirect,'error');
      return {signal: options.signal};
    };
    const result=await fetchWithTimeout('https://fixture.invalid',{},15);
    await new Promise(resolve=>setTimeout(resolve,40));
    assert.equal(result.signal.aborted,true);
  } finally {globalThis.fetch=originalFetch;}
});
