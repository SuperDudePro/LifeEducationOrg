import {
  LIMITS,
  getString,
  normalizeHistory,
  readJsonBody,
  validSameSiteOrigin,
} from "./ask/lib.mjs";
import {
  clientIp,
  durableRateLimit,
  fetchWithTimeout,
  requestTooLarge,
} from "./_security.mjs";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Bound this optional public email path even across rotating IPs.
const ESCALATION_DAILY_LIMIT = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

function json(response, status, body) {
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  return response.status(status).json(body);
}

async function sendEmail(apiKey, payload) {
  return fetchWithTimeout("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }, 8_000);
}

export default async function handler(request, response) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    return json(response, 405, { ok: false, error: "Method not allowed." });
  }
  if (!validSameSiteOrigin(request)) {
    return json(response, 403, { ok: false, error: "Request origin was not accepted." });
  }
  if (requestTooLarge(request, 12_288)) {
    return json(response, 413, { ok: false, error: "Request is too large." });
  }
  const rate = await durableRateLimit(`le:escalate:ip:${clientIp(request)}`, {
    limit: 4,
    windowMs: 60 * 60 * 1000,
  });
  if (!rate.allowed) {
    return json(response, rate.unavailable ? 503 : 429, {
      ok: false,
      error: rate.unavailable
        ? "Question forwarding is temporarily unavailable."
        : "Please wait before sending another note.",
    });
  }

  let body;
  try {
    body = await readJsonBody(request);
  } catch {
    return json(response, 400, { ok: false, error: "Invalid request." });
  }
  if (getString(body, "website")) return json(response, 200, { ok: true });

  const question = getString(body, "question", LIMITS.questionChars);
  const note = getString(body, "note", 1800);
  const email = getString(body, "email", 180).toLowerCase();
  const wantsCopy = body?.sendCopy === true;
  const history = normalizeHistory(body.history);

  if (!question) return json(response, 400, { ok: false, error: "There is no question to send." });
  if (email && !EMAIL_PATTERN.test(email)) return json(response, 400, { ok: false, error: "Use a valid email address." });

  const {
    RESEND_API_KEY,
    ASK_FROM_EMAIL = process.env.CONTACT_FROM_EMAIL,
    ASK_TO_EMAIL = process.env.CONTACT_TO_EMAIL,
  } = process.env;
  if (!RESEND_API_KEY || !ASK_FROM_EMAIL || !ASK_TO_EMAIL) {
    return json(response, 503, { ok: false, error: "Question forwarding is not configured yet." });
  }

  const transcript = history.map((message) => `${message.role.toUpperCase()}: ${message.content}`).join("\n\n");
  const text = [
    "Ask LifeEducation escalation",
    email ? `Visitor email: ${email}` : "Visitor email: not provided",
    "",
    "Current question:",
    question,
    note ? `\nVisitor note:\n${note}` : "",
    transcript ? `\nBounded conversation:\n${transcript}` : "",
  ].filter(Boolean).join("\n");
  const budget = await durableRateLimit("le:escalate:global:owner", { limit: ESCALATION_DAILY_LIMIT, windowMs: DAY_MS });
  if (!budget.allowed) {
    response.setHeader("Retry-After", String(Math.max(1, Math.ceil((budget.resetAt - Date.now()) / 1000))));
    return json(response, 503, { ok: false, error: "Question forwarding is temporarily unavailable." });
  }

  let ownerResponse;
  try {
    ownerResponse = await sendEmail(RESEND_API_KEY, {
    from: ASK_FROM_EMAIL,
    to: [ASK_TO_EMAIL],
    reply_to: email || undefined,
    subject: "LifeEducation question needs a human answer",
    text,
    });
  } catch {
    console.error("Ask LifeEducation escalation acceptance could not be confirmed.");
    return json(response, 502, { ok: false, error: "Question acceptance could not be confirmed. Please avoid sending a duplicate." });
  }
  if (!ownerResponse.ok) {
    console.error(`Ask LifeEducation escalation failed (${ownerResponse.status}).`);
    return json(response, 502, { ok: false, error: "The question could not be sent." });
  }

  if (wantsCopy && email) {
    const copyRate = await durableRateLimit(`le:escalate:copy:${email}`, { limit: 2, windowMs: 24 * 60 * 60 * 1000 });
    if (!copyRate.allowed) {
      return json(response, 200, { ok: true, warning: "Your question was sent, but the email copy could not be delivered." });
    }
    // The owner-send global limit also bounds copies (at most one per escalation).
    // Once the owner send is accepted, a copy failure cannot turn it into a failed submission.
    let copyResponse;
    try {
      copyResponse = await sendEmail(RESEND_API_KEY, {
      from: ASK_FROM_EMAIL,
      to: [email],
      subject: "Copy of your LifeEducation question",
      text: `Your question was passed to Will.\n\n${question}${note ? `\n\nYour note:\n${note}` : ""}`,
      });
    } catch {
      return json(response, 200, { ok: true, warning: "Your question was sent, but the email copy could not be delivered." });
    }
    if (!copyResponse.ok) {
      return json(response, 200, { ok: true, warning: "Your question was sent, but the email copy could not be delivered." });
    }
  }
  return json(response, 200, { ok: true });
}
