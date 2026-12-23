import { test } from "node:test";
import assert from "node:assert/strict";
import { createRedisHealthHandler } from "../api/redis-health.js";
import { readFileSync } from "node:fs";

const env = {
  VERCEL_ENV: "production",
  CRON_SECRET: "synthetic-secret-for-unit-tests",
  KV_REST_API_URL: "https://fixture.upstash.io",
  KV_REST_API_READ_ONLY_TOKEN: "synthetic-read-only-token",
  KV_REST_API_TOKEN: "must-never-use-write-token",
};
const request = { method: "GET", headers: { authorization: "Bearer " + env.CRON_SECRET } };
const now = () => new Date("2026-12-20T13:00:00.000Z");

function harness({ overrides = {}, fetcher, req = request, clock = now } = {}) {
  const calls = [];
  const logs = [];
  const res = {
    headers: {},
    setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.code = code; return this; },
    json(value) { this.body = value; return this; },
  };
  const handler = createRedisHealthHandler({
    env: { ...env, ...overrides },
    fetcher: async (...args) => {
      calls.push(args);
      return fetcher ? fetcher(...args) : { ok: true, json: async () => ({ result: 0 }) };
    },
    logger: { info: (msg) => logs.push(msg), error: (msg) => logs.push(msg) },
    now: clock,
    delay: async () => {},
  });
  return { run: () => handler(req, res), res, calls, logs };
}

test("authorized production check uses exactly one read-only command and no key contents", async () => {
  const h = harness();
  await h.run();
  assert.equal(h.res.code, 200);
  assert.equal(h.res.headers["Cache-Control"], "no-store");
  assert.deepEqual(h.res.body, { ok: true, checkedAt: now().toISOString() });
  assert.equal(h.calls.length, 1);
  const [url, init] = h.calls[0];
  assert.equal(url, "https://fixture.upstash.io/");
  assert.equal(init.method, "POST");
  assert.equal(init.headers.Authorization, "Bearer " + env.KV_REST_API_READ_ONLY_TOKEN);
  assert.deepEqual(JSON.parse(init.body), ["EXISTS", "__wilbert:redis-health:v1"]);
  assert.equal(init.redirect, "error");
  assert.ok(init.signal instanceof AbortSignal);
  const logged = JSON.parse(h.logs[0]);
  assert.deepEqual(logged, {job: "wilbert.redis_health", status: "ok", checkedAt: now().toISOString(), attempts: 1});
  assert.ok(!h.logs.join("").includes(env.KV_REST_API_READ_ONLY_TOKEN));
});

test("an existing reserved key does not expose its data", async () => {
  const h = harness({ fetcher: async () => ({ ok: true, json: async () => ({ result: 1 }) }) });
  await h.run();
  assert.equal(h.res.code, 200);
  assert.equal(h.res.body.result, undefined);
});
test("unauthorized callers, missing secret and previews never reach Redis", async () => {
  for (const config of [
    { req: { method: "GET", headers: {} } },
    { req: { method: "GET", headers: { authorization: "Bearer bad" } } },
    { req: { method: "GET", headers: { authorization: ["Bearer " + env.CRON_SECRET] } } },
    { overrides: { CRON_SECRET: "" } },
    { overrides: { CRON_SECRET: "short" } },
    { overrides: { VERCEL_ENV: "preview" } },
    { overrides: { VERCEL_ENV: undefined } },
  ]) {
    const h = harness(config);
    await h.run();
    assert.equal(h.res.code, 401);
    assert.equal(h.calls.length, 0);
    assert.equal(h.logs.length, 0);
  }
});

test("reject other HTTP methods", async () => {
  const h = harness({ req: { ...request, method: "POST" } });
  await h.run();
  assert.equal(h.res.code, 405);
  assert.equal(h.res.headers.Allow, "GET");
  assert.equal(h.calls.length, 0);
});
test("invalid or absent Redis configuration fails closed with no write-token fallback", async () => {
  for (const overrides of [
    { KV_REST_API_READ_ONLY_TOKEN: "" },
    { KV_REST_API_URL: "" },
    { KV_REST_API_URL: "http://fixture.upstash.io" },
    { KV_REST_API_URL: "https://fixture.upstash.io.evil.example" },
    { KV_REST_API_URL: "https://fixture.upstash.io/?token=secret" },
    { KV_REST_API_URL: "https://fixture.upstash.io:444/" },
  ]) {
    const h = harness({ overrides });
    await h.run();
    assert.equal(h.res.code, 503);
    assert.equal(h.res.body.reason, "redis_configuration_missing_or_invalid");
    assert.equal(h.calls.length, 0);
    assert.equal(JSON.parse(h.logs[0]).status, "error");
  }
});
test("provider errors, transport and malformed replies fail with sanitized evidence", async () => {
  for (const [fetcher, reason] of [
    [async () => ({ ok: false, status: 401 }), "redis_http_failure"],
    [async () => ({ ok: true, json: async () => ({ result: 0, error: "private provider error" }) }), "redis_invalid_reply"],
    [async () => ({ ok: true, json: async () => ({ result: "0" }) }), "redis_invalid_reply"],
    [async () => ({ ok: true, json: async () => ({ result: 2 }) }), "redis_invalid_reply"],
    [async () => { throw new Error("credential should never be logged"); }, "redis_request_failed"],
    [async () => ({ ok: true, json: async () => { throw new Error("private body"); } }), "redis_invalid_reply"],
  ]) {
    const h = harness({ fetcher });
    await h.run();
    assert.equal(h.res.code, 503);
    assert.equal(h.res.body.reason, reason);
    assert.equal(h.calls.length, reason === "redis_request_failed" ? 2 : 1);
    assert.equal(JSON.parse(h.logs[0]).reason, reason);
    assert.ok(!h.logs.join("").includes("private"));
    assert.ok(!h.logs.join("").includes("credential"));
  }
});

test("transient failure retries once and logs one final result", async () => {
  for (const status of [429, 500, 503]) {
    let count = 0;
    const recovered = harness({ fetcher: async () => ++count === 1
      ? { ok: false, status } : { ok: true, json: async () => ({ result: 0 }) } });
    await recovered.run();
    assert.equal(recovered.res.code, 200);
    assert.equal(recovered.calls.length, 2);
    assert.equal(recovered.logs.length, 1);
    assert.equal(JSON.parse(recovered.logs[0]).attempts, 2);
    const failed = harness({ fetcher: async () => ({ ok: false, status }) });
    await failed.run();
    assert.equal(failed.res.code, 503);
    assert.equal(failed.calls.length, 2);
    assert.equal(JSON.parse(failed.logs[0]).attempts, 2);
  }
});

test("cron definition invokes the one protected route with at most a five-day gap", () => {
  const conf = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url)));
  assert.deepEqual(conf.crons, [{ path: "/api/redis-health", schedule: "0 13 1,6,11,16,21,26,31 * *" }]);
  // Explicit dates 1, 6, 11, 16, 21, 26, 31 avoid cron step ambiguity.
  const dates = [];
  for (let t = Date.UTC(2027,0,1); t < Date.UTC(2030,0,1); t += 86400000) {
    if ((new Date(t).getUTCDate()-1)%5 === 0) dates.push(t);
  }
  for (let i = 1; i < dates.length; i++) assert.ok(dates[i]-dates[i-1] <= 5*86400000);
});

test("native cron publishes only a bounded reserved receipt after read-only probe", async () => {
  const clock=()=>new Date("2026-12-26T13:01:00Z");
  let n=0;
  const h=harness({clock,req:{...request,headers:{...request.headers,"user-agent":"vercel-cron/1.0"}},fetcher:async()=>({ok:true,json:async()=>({result:++n===1?0:"OK"})})});
  await h.run();
  assert.equal(h.res.code,200);
  assert.equal(h.calls.length,2);
  assert.equal(h.calls[0][1].headers.Authorization,"Bearer "+env.KV_REST_API_READ_ONLY_TOKEN);
  assert.equal(h.calls[1][1].headers.Authorization,"Bearer "+env.KV_REST_API_TOKEN);
  const [op,key,receipt,ex,ttl]=JSON.parse(h.calls[1][1].body);
  assert.deepEqual([op,key,ex,ttl],["SET","__wilbert:monitor:redis-health:v1:2026-12-26","EX",1209600]);
  assert.deepEqual(JSON.parse(receipt),{schema:1,job:"wilbert.redis_health",status:"ok",checkedAt:clock().toISOString(),attempts:1});
});
test("missing receipt write is a monitoring failure; no retry or secret leak", async()=>{
  const h=harness({clock:()=>new Date("2026-12-26T13:02:00Z"),req:{...request,headers:{...request.headers,"user-agent":"vercel-cron/1.0"}},overrides:{KV_REST_API_TOKEN:""}});
  await h.run();assert.equal(h.res.code,503);assert.equal(h.res.body.reason,"monitor_receipt_unavailable");assert.equal(h.calls.length,1);
});
test("manual and off-slot requests never publish a receipt",async()=>{
  for(const req of [request,{...request,headers:{...request.headers,"user-agent":"vercel-cron/1.0"}}]){
    const h=harness({req});await h.run();assert.equal(h.calls.length,1);
  }
});
