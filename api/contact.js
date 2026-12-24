import {
  clientIp,
  durableRateLimit,
  fetchWithTimeout,
  rejectUnsafeRequest,
} from "./_security.mjs";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROVIDER_ERRORS = new Set([
  "validation_error", "invalid_idempotency_key", "invalid_idempotent_request",
  "concurrent_idempotent_requests", "not_found", "rate_limit_exceeded",
  "missing_required_field", "application_error", "missing_api_key",
  "restricted_api_key", "invalid_permission", "suspended_api_key",
]);

function getString(body, key) {
  const value = body && typeof body === "object" ? body[key] : undefined;
  return typeof value === "string" ? value.trim() : "";
}

function readBody(request) {
  if (request.body && typeof request.body === "object") return request.body;
  if (typeof request.body === "string") {
    try { return JSON.parse(request.body); } catch { return null; }
  }
  return null;
}

function result(response, status, outcome, subscription, code, error) {
  const ok = outcome === "accepted" || outcome === "accepted_subscription_unconfirmed";
  // Keep an old cached browser functional without claiming an active subscription.
  const warning = outcome === "accepted_subscription_unconfirmed"
    ? "Message accepted for delivery, but the email subscription could not be confirmed."
    : undefined;
  return response.status(status).json({
    v: 1, ok, outcome, subscription, ...(code ? { code } : {}),
    ...(error ? { error } : {}), ...(warning ? { warning } : {}),
  });
}

function reject(response, status, code, error) {
  return result(response, status, "rejected_before_send", "not_attempted", code, error);
}

function unknown(response, status, code = "provider_unavailable") {
  return result(response, status, "delivery_acceptance_unknown", "not_attempted", code,
    "Message acceptance could not be confirmed. Please do not send a new copy unless you intend to.");
}

function accepted(response, subscription) {
  return result(response, 200, subscription === "unconfirmed"
    ? "accepted_subscription_unconfirmed" : "accepted", subscription);
}

async function resendRequest(path, apiKey, options = {}) {
  return fetchWithTimeout(`https://api.resend.com${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
}

async function safeJson(response) {
  try { return await response.json(); } catch { return null; }
}

function hasReceipt(body) {
  return body !== null && typeof body === "object" && !Array.isArray(body)
    && typeof body.id === "string" && body.id.trim().length > 0
    && body.ok !== false && body.success !== false
    && body.error == null && !PROVIDER_ERRORS.has(body.name)
    && !(typeof body.statusCode === "number" && body.statusCode >= 400);
}

function providerErrorName(body) {
  return PROVIDER_ERRORS.has(body?.name) ? body.name : "unclassified";
}

function logFailure(step, status, body) {
  console.error("contact_api", { step, providerStatus: status, providerErrorName: providerErrorName(body) });
}

async function recordPreference(email, name, apiKey, segmentId) {
  let step = "retrieve_contact";
  try {
    const lookup = await resendRequest(`/contacts/${encodeURIComponent(email)}`, apiKey, { method: "GET" });
    const contact = await safeJson(lookup);
    if (lookup.status === 404) {
      step = "create_contact";
      // Never explicitly clear an unsubscribe. Creation is attempted only after
      // a documented not-found response; duplicate/create races are not retried.
      const created = await resendRequest("/contacts", apiKey, {
        method: "POST",
        body: JSON.stringify({ email, first_name: name, segments: [{ id: segmentId }] }),
      });
      const receipt = await safeJson(created);
      if (created.ok && hasReceipt(receipt)) return true;
      logFailure(step, created.status, receipt);
      return false;
    }
    if (!lookup.ok || !hasReceipt(contact) || typeof contact.unsubscribed !== "boolean") {
      logFailure(step, lookup.status, contact);
      return false;
    }
    // An opt-out is not an error to reveal publicly; do not write anything.
    if (contact.unsubscribed) return true;
    step = "add_segment";
    const added = await resendRequest(
      `/contacts/${encodeURIComponent(contact.id)}/segments/${encodeURIComponent(segmentId)}`,
      apiKey, { method: "POST" },
    );
    const receipt = await safeJson(added);
    // The documented response ID is the segment ID, not the contact ID.
    if (added.ok && hasReceipt(receipt) && receipt.id === segmentId) return true;
    logFailure(step, added.status, receipt);
    return false;
  } catch {
    logFailure(step, null, null);
    return false;
  }
}

export default async function handler(request, response) {
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    return reject(response, 405, "method_not_allowed", "Method not allowed.");
  }
  // Preserve the shared security implementation and adapt only its response.
  const securityReply = {
    status(status) {
      return { json: body => reject(response, status, status === 403 ? "origin_rejected" : "body_too_large", body.error) };
    },
  };
  if (rejectUnsafeRequest(request, securityReply, { maxBytes: 8_192 })) return;

  const body = readBody(request);
  const wantsSubscription = getString(body, "subscribe") === "yes";
  if (getString(body, "website")) {
    return accepted(response, wantsSubscription ? "recorded" : "not_requested");
  }
  const name = getString(body, "name");
  const email = getString(body, "email").toLowerCase();
  const subject = getString(body, "subject") || "New contact message";
  const message = getString(body, "message");
  // Compatibility with older bundles: missing key is allowed, malformed present key is not.
  const key = body?.idempotencyKey;
  if (key !== undefined && (typeof key !== "string" || !UUID_V4.test(key))) {
    return reject(response, 400, "invalid_attempt_key", "Please refresh the form before trying again.");
  }

  if (!name || !email || !message) {
    return reject(response, 400, "validation_error", "Name, email, and message are required.");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 180) {
    return reject(response, 400, "validation_error", "Use a valid email address.");
  }
  if (message.length > 4000 || name.length > 120 || subject.length > 160) {
    return reject(response, 400, "validation_error", "One of the fields is too long.");
  }

  // An exhausted/unavailable IP must not consume another address's quota.
  const ipRate = await durableRateLimit(`le:contact:ip:${clientIp(request)}`, { limit: 8, windowMs: 60 * 60 * 1000 });
  const emailRate = ipRate.allowed
    ? await durableRateLimit(`le:contact:email:${email}`, { limit: 4, windowMs: 24 * 60 * 60 * 1000 })
    : { allowed: true };
  if (!ipRate.allowed || !emailRate.allowed) {
    response.setHeader("Retry-After", "3600");
    const unavailable = ipRate.unavailable || emailRate.unavailable;
    return reject(response, unavailable ? 503 : 429, unavailable ? "rate_unavailable" : "rate_limited",
      unavailable ? "The form is temporarily unavailable." : "Please wait before sending another message.");
  }

  const {
    CONTACT_FROM_EMAIL,
    CONTACT_SUBJECT_PREFIX = "LifeEducation",
    CONTACT_TO_EMAIL,
    RESEND_API_KEY,
    RESEND_LE_SEGMENT_ID,
  } = process.env;
  if (!RESEND_API_KEY || !CONTACT_TO_EMAIL || !CONTACT_FROM_EMAIL) {
    logFailure("mail_configuration", null, null);
    return reject(response, 503, "not_configured", "The form is temporarily unavailable.");
  }

  let sendResponse;
  let receipt;
  try {
    // Fixed JSON key order and normalized human content; consent is independent.
    sendResponse = await resendRequest("/emails", RESEND_API_KEY, {
      method: "POST",
      ...(key === undefined ? {} : { headers: { "Idempotency-Key": key } }),
      body: JSON.stringify({
        from: CONTACT_FROM_EMAIL,
        to: [CONTACT_TO_EMAIL],
        reply_to: email,
        subject: `${CONTACT_SUBJECT_PREFIX}: ${subject}`.slice(0, 160),
        text: [`Name: ${name}`, `Email: ${email}`, `Subject: ${subject}`, "", message].join("\n"),
      }),
    });
    receipt = await safeJson(sendResponse);
  } catch {
    logFailure("send_email", null, null);
    return unknown(response, 504);
  }
  if (!sendResponse.ok || !hasReceipt(receipt)) {
    const status = sendResponse.status;
    const code = providerErrorName(receipt);
    logFailure("send_email", status, receipt);
    if (status === 409) {
      if (code === "invalid_idempotent_request") {
        return reject(response, 409, "idempotency_conflict", "This message conflicts with an earlier attempt. Please review before sending a new message.");
      }
      return unknown(response, 409, code === "concurrent_idempotent_requests" ? "in_progress" : "provider_unavailable");
    }
    // Only documented definite pre-acceptance rejection statuses are treated as such.
    if ([400, 401, 403, 422, 429].includes(status) && code !== "unclassified") {
      return reject(response, 502, "provider_rejected", "The message was not accepted for delivery.");
    }
    return unknown(response, 502);
  }

  if (!wantsSubscription) return accepted(response, "not_requested");
  if (!RESEND_LE_SEGMENT_ID) {
    logFailure("segment_configuration", null, null);
    return accepted(response, "unconfirmed");
  }
  const recorded = await recordPreference(email, name, RESEND_API_KEY, RESEND_LE_SEGMENT_ID);
  return accepted(response, recorded ? "recorded" : "unconfirmed");
}
