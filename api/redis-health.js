import { timingSafeEqual } from "node:crypto";

// A single read-only, billable Redis command against the shared Marketplace
// store (LifeEducation and Our Old Dad). It never reads a key's contents.
const HEALTH_KEY = "__wilbert:redis-health:v1";
const JOB = "wilbert.redis_health";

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
    const report = (status, reason) => {
      const evidence = { job: JOB, status, checkedAt, attempts, ...(reason ? { reason } : {}) };
      if (status === "ok") logger.info(JSON.stringify(evidence));
      else logger.error(JSON.stringify(evidence));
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
