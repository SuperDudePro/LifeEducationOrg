import { timingSafeEqual } from "node:crypto";

// A read-only Redis probe against the shared Marketplace store (LifeEducation
// and Our Old Dad); it never reads application key contents. Native scheduled
// runs separately publish a small fixed-namespace monitoring receipt.
const HEALTH_KEY = "__wilbert:redis-health:v1";
const JOB = "wilbert.redis_health";
// A receipt is separate from the read-only probe. Only the authenticated
// native cron in its expected UTC window can publish a bounded fixed-key receipt.
export function receiptKey(at) {
  const d = new Date(at);
  if (![1,6,11,16,21,26,31].includes(d.getUTCDate()) || d.getUTCHours() < 13 || d.getUTCHours() >= 15) return null;
  return "__wilbert:monitor:redis-health:v1:" + d.toISOString().slice(0,10);
}

function authorized(header, secret) {
  if (typeof secret !== "string" || secret.length < 16 || typeof header !== "string") return false;
  const expected = Buffer.from("Bearer " + secret);
  const actual = Buffer.from(header);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function endpoint(raw) {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".upstash.io") ||
        url.username || url.password || url.search || url.hash ||
        url.port || (url.pathname !== "/" && url.pathname !== "")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function createRedisHealthHandler({
  env = process.env,
  fetcher = globalThis.fetch,
  logger = console,
  now = () => new Date(),
  delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  return async function handler(request, response) {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    if (request.method !== "GET") {
      response.setHeader("Allow", "GET");
      return response.status(405).json({ ok: false });
    }
    // Production only; previews must never generate maintenance traffic.
    if (env.VERCEL_ENV !== "production" || !authorized(request.headers?.authorization, env.CRON_SECRET)) {
      return response.status(401).json({ ok: false });
    }

    const checkedAt = now().toISOString();
    let attempts = 0;
    const report = async (status, reason) => {
      const evidence = { job: JOB, status, checkedAt, attempts, ...(reason ? { reason } : {}) };
      if (status === "ok") logger.info(JSON.stringify(evidence));
      else logger.error(JSON.stringify(evidence));
      const key = request.headers?.["user-agent"] === "vercel-cron/1.0" ? receiptKey(checkedAt) : null;
      if (key) {
        // Use the existing store, a reserved per-slot key and a 14-day TTL.
        // Do not retry a receipt write or fall back to another credential.
        try {
          const writer = env.KV_REST_API_TOKEN;
          if (!url || !writer) throw Error("receipt_unavailable");
          const result = await fetcher(url, {
            method: "POST", headers: { Authorization: "Bearer " + writer, "Content-Type": "application/json" },
            body: JSON.stringify(["SET",key,JSON.stringify({schema:1,job:JOB,status,checkedAt,attempts}),"EX",1209600]),
            signal: AbortSignal.timeout(5000), redirect: "error", cache: "no-store",
          });
          if (!result.ok) throw Error("receipt_unavailable");
          const payload = await result.json();
          if (payload?.error || payload?.result !== "OK") throw Error("receipt_unavailable");
          logger.info("WILBERT_MONITOR_RECEIPT_RECORDED");
        } catch {
          logger.error("WILBERT_MONITOR_RECEIPT_UNAVAILABLE");
          return response.status(503).json({ok:false,checkedAt,reason:"monitor_receipt_unavailable"});
        }
      }
      return response.status(status === "ok" ? 200 : 503).json({
        ok: status === "ok", checkedAt, ...(reason ? { reason } : {}),
      });
    };

    const url = endpoint(env.KV_REST_API_URL);
    const token = env.KV_REST_API_READ_ONLY_TOKEN;
    if (!url || !token) return report("error", "redis_configuration_missing_or_invalid");

    // At most one retry for transport failures, throttling, or provider 5xx.
    // Every attempt is read-only and idempotent; no retry on bad auth/config.
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      attempts = attempt;
      let result;
      try {
        result = await fetcher(url, {
          method: "POST",
          headers: {
            Authorization: "Bearer " + token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(["EXISTS", HEALTH_KEY]),
          signal: AbortSignal.timeout(5_000),
          redirect: "error",
          cache: "no-store",
        });
      } catch {
        if (attempt === 1) { await delay(250); continue; }
        return report("error", "redis_request_failed");
      }
      if (!result.ok) {
        if (attempt === 1 && (result.status === 429 || result.status >= 500)) {
          await delay(250);
          continue;
        }
        return report("error", "redis_http_failure");
      }

      try {
        const payload = await result.json();
        if (payload?.error || (payload?.result !== 0 && payload?.result !== 1)) {
          return report("error", "redis_invalid_reply");
        }
        return report("ok");
      } catch {
        // Do not print provider payloads, URLs, credentials or exception text.
        return report("error", "redis_invalid_reply");
      }
    }
    return report("error", "redis_request_failed");
  };
}

export default createRedisHealthHandler();
