// Synthetic-only shared handler harness for node:test and browser acceptance.
// No real environment secrets are used, and unrecognized fetches never reach I/O.
import assert from 'node:assert/strict';
import net from 'node:net';

export const fixtureKey = '0926a8c1-cc86-44d2-9bfa-5f500f581143';
export const fixtureSegment = '78261eea-8f8b-4381-83c6-79fa7120f1cf';
export const fixtureContact = 'e169aa45-1ecf-4183-9955-b1499d5701d3';
export const fixtureEmail = 'visitor+tag@example.invalid';
export const fixtureBody = {
  name: 'Fixture visitor', email: fixtureEmail, subject: 'Fixture subject',
  message: 'Synthetic message canary', subscribe: 'no', website: '', idempotencyKey: fixtureKey,
};
export const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' },
});
const fixtureEnv = {
  NODE_ENV: 'production',
  KV_REST_API_URL: 'https://fixture.invalid/redis',
  KV_REST_API_TOKEN: 'fixture-kv-token',
  RESEND_API_KEY: 'fixture-resend-token',
  CONTACT_FROM_EMAIL: 'sender@example.invalid',
  CONTACT_TO_EMAIL: 'recipient@example.invalid',
  CONTACT_SUBJECT_PREFIX: 'LifeEducation',
  RESEND_LE_SEGMENT_ID: fixtureSegment,
};
const paths = {
  kv: ['https://fixture.invalid/redis', 'POST'],
  email: ['https://api.resend.com/emails', 'POST'],
  lookup: [`https://api.resend.com/contacts/${encodeURIComponent(fixtureEmail)}`, 'GET'],
  create: ['https://api.resend.com/contacts', 'POST'],
  segment: [`https://api.resend.com/contacts/${fixtureContact}/segments/${fixtureSegment}`, 'POST'],
};

let fixtureActive = false;
export async function executeContact({ body = fixtureBody, method = 'POST', headers = {}, env = {}, responses = {} } = {}) {
  assert.equal(fixtureActive, false, 'Fixture must run sequentially');
  fixtureActive = true;
  const oldEnv = Object.fromEntries(Object.keys(fixtureEnv).map(k => [k, process.env[k]]));
  const oldFetch = globalThis.fetch;
  const oldConnect = net.Socket.prototype.connect;
  const oldError = console.error;
  const oldWarn = console.warn;
  const oldLog = console.log;
  const calls = [], violations = [], logs = [];
  const response = { status: undefined, body: undefined, headers: {}, calls, logs };
  try {
    for (const [key, value] of Object.entries({ ...fixtureEnv, ...env })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    const block = message => {
      violations.push(message);
      throw new Error('UNEXPECTED_NETWORK_CALL');
    };
    // Node internals pass either normalized [options, callback] or direct arguments.
    net.Socket.prototype.connect = function (...args) {
      const raw = Array.isArray(args[0]) ? args[0][0] : args[0];
      const host = typeof raw === 'object' ? raw?.host : typeof args[1] === 'string' ? args[1] : undefined;
      if (!['127.0.0.1', '::1', 'localhost'].includes(host)) return block('non-loopback socket');
      return oldConnect.apply(this, args);
    };
    globalThis.fetch = async (url, init) => {
      const found = Object.entries(paths).find(([, [allowed, expectedMethod]]) =>
        url === allowed && init?.method === expectedMethod);
      if (!found) return block('unrecognized URL or method');
      const [key] = found;
      const auth = new Headers(init.headers).get('authorization');
      if (auth !== `Bearer ${key === 'kv' ? fixtureEnv.KV_REST_API_TOKEN : fixtureEnv.RESEND_API_KEY}`) return block('non-synthetic authorization');
      const raw = init.body;
      const parsed = raw === undefined ? undefined : JSON.parse(raw);
      const idempotencyKey = new Headers(init.headers).get('Idempotency-Key');
      const call = { key, raw, parsed, idempotencyKey };
      calls.push(call);
      if (key === 'kv' && (!Array.isArray(parsed) || parsed[0] !== 'EVAL' || !/^rate:le:contact:(ip|email):/.test(parsed[3]))) return block('unexpected KV command');
      const defaults = {
        kv: () => json({ result: [1, 3600000] }),
        email: () => json({ id: 'fixture-email-receipt' }),
        lookup: () => json({ name: 'not_found' }, 404),
        create: () => json({ object: 'contact', id: fixtureContact }),
        segment: () => json({ id: fixtureSegment }),
      };
      return (responses[key] ?? defaults[key])(call);
    };
    console.error = console.warn = console.log = (...args) => logs.push(args);
    // Import only after synthetic production env and network guard are installed.
    const { default: handler } = await import('../api/contact.js');
    const req = { method, headers: { host: 'fixture.invalid', origin: 'https://fixture.invalid', 'x-forwarded-for': '192.0.2.1', ...headers }, body };
    const res = {
      setHeader: (name, value) => { response.headers[name] = value; },
      status: code => { response.status = code; return res; },
      json: value => { response.body = value; return res; },
    };
    await handler(req, res);
  } finally {
    globalThis.fetch = oldFetch;
    net.Socket.prototype.connect = oldConnect;
    console.error = oldError; console.warn = oldWarn; console.log = oldLog;
    for (const [key, value] of Object.entries(oldEnv)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    fixtureActive = false;
    assert.deepEqual(violations, [], 'Hard network isolation failure');
  }
  return response;
}
export const providerCalls = result => result.calls.filter(c => c.key !== 'kv');
export const callKeys = result => providerCalls(result).map(c => c.key);
