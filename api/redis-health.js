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
    const report = (status, reason) => {
      const evidence = { job: JOB, status, checkedAt, ...(reason ? { reason } : {}) };
      if (status === "ok") logger.info(JSON.stringify(evidence));
      else logger.error(JSON.stringify(evidence));
      return response.status(status === "ok" ? 200 : 503).json({
        ok: status === "ok", checkedAt, ...(reason ? { reason } : {}),
      });
    };

    const url = endpoint(env.KV_REST_API_URL);
    const token = env.KV_REST_API_READ_ONLY_TOKEN;
    if (!url || !token) return report("error", "redis_configuration_missing_or_invalid");

    try {
      const result = await fetcher(url, {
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
      if (!result.ok) return report("error", "redis_http_failure");
      const payload = await result.json();
      if (payload?.error || (payload?.result !== 0 && payload?.result !== 1)) {
        return report("error", "redis_invalid_reply");
      }
      return report("ok");
    } catch {
      // Do not print provider payloads, URLs, credentials or exception text.
      return report("error", "redis_request_failed");
    }
  };
}

export default createRedisHealthHandler();
