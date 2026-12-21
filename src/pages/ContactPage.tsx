import { type CSSProperties, type FormEvent, useRef, useState } from "react";
import { PageIntro } from "../components/PageIntro";
import { PageShell } from "../components/PageShell";

type FormState = "idle" | "sending" | "sent" | "partial" | "error" | "hold";
type Attempt = {
  key: string;
  snapshot: Record<string, string>;
  createdAt: number;
  uncertain: boolean;
  conflict: boolean;
};
const replayWindowMs = 23 * 60 * 60 * 1000;

function parseResult(status: number, value: unknown, optedIn: boolean) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  if (data.v !== 1) return null;
  if (status === 200 && data.ok === true && data.code === undefined) {
    if (data.outcome === "accepted" && data.subscription === (optedIn ? "recorded" : "not_requested")) {
      return { outcome: "accepted" as const };
    }
    if (optedIn && data.outcome === "accepted_subscription_unconfirmed" && data.subscription === "unconfirmed") {
      return { outcome: "partial" as const };
    }
  }
  if (status >= 400 && status <= 599 && data.ok === false && data.subscription === "not_attempted") {
    if (data.outcome === "rejected_before_send" && typeof data.code === "string") {
      return { outcome: "rejected" as const, code: data.code };
    }
    if (data.outcome === "delivery_acceptance_unknown") return { outcome: "unknown" as const };
  }
  return null;
}

function rejectedMessage(code: string) {
  switch (code) {
    case "validation_error": return "Please check the fields and try again.";
    case "rate_limited": return "Please wait before sending another message.";
    case "body_too_large": return "The message is too large. Please shorten it.";
    default: return "The message was not accepted for delivery. Please try again later.";
  }
}

const formStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "1rem",
  marginTop: "1.35rem",
  maxWidth: "760px",
};

const hiddenFieldStyle: CSSProperties = {
  position: "absolute",
  left: "-9999px",
  width: "1px",
  height: "1px",
  overflow: "hidden",
};

const fieldStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "0.35rem",
};

const labelStyle: CSSProperties = {
  color: "#0f172a",
  fontWeight: 800,
};

const controlStyle: CSSProperties = {
  width: "100%",
  border: "2px solid rgba(15,23,42,0.18)",
  borderRadius: "14px",
  color: "#0f172a",
  font: "inherit",
  padding: "0.78rem 0.85rem",
};

const textareaStyle: CSSProperties = {
  ...controlStyle,
  minHeight: "190px",
  resize: "vertical",
};

const checkboxRowStyle: CSSProperties = {
  alignItems: "flex-start",
  display: "flex",
  gap: "0.7rem",
};

const checkboxStyle: CSSProperties = {
  flex: "0 0 auto",
  height: "1.1rem",
  marginTop: "0.15rem",
  width: "1.1rem",
};

const checkboxTextStyle: CSSProperties = {
  color: "#334155",
  lineHeight: 1.5,
};

const statusStyle: CSSProperties = {
  color: "#0D4B39",
  fontWeight: 800,
  marginBottom: 0,
};

const warningStatusStyle: CSSProperties = {
  ...statusStyle,
  color: "#7c4a03",
};

const errorStatusStyle: CSSProperties = {
  ...statusStyle,
  color: "#8b1a1a",
};

export function ContactPage() {
  const [formState, setFormState] = useState<FormState>("idle");
  const [notice, setNotice] = useState("");
  const [canRetry, setCanRetry] = useState(false);
  const inFlight = useRef(false);
  const attemptRef = useRef<Attempt | null>(null);

  function hold(attempt: Attempt, message: string, conflict = false) {
    attempt.conflict ||= conflict;
    attempt.uncertain = true;
    setCanRetry(!attempt.conflict && Date.now() - attempt.createdAt < replayWindowMs);
    setNotice(message);
    setFormState("hold");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    const form = event.currentTarget;
    try {
      let attempt = attemptRef.current;
      if (attempt?.uncertain) {
        if (attempt.conflict || Date.now() - attempt.createdAt >= replayWindowMs) {
          hold(attempt, "The earlier message may have been accepted. A safe same-attempt retry is no longer available. Only start a new message if you accept the risk of a duplicate.", true);
          return;
        }
      } else {
        const data = new FormData(form);
        const snapshot = Object.fromEntries(
          [...data.entries()].filter((entry): entry is [string, string] => typeof entry[1] === "string"),
        );
        try {
          attempt = { key: crypto.randomUUID(), snapshot, createdAt: Date.now(), uncertain: false, conflict: false };
        } catch {
          setNotice("Your browser could not initialize a safe submission. Please reload or use a current browser.");
          setFormState("error");
          return;
        }
        attemptRef.current = attempt;
      }

      setFormState("sending");
      setNotice("");
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...attempt.snapshot, idempotencyKey: attempt.key }),
        signal: AbortSignal.timeout(45000),
      });
      const data: unknown = await response.json().catch(() => null);
      const optedIn = attempt.snapshot.subscribe === "yes";
      const parsed = parseResult(response.status, data, optedIn);

      if (parsed?.outcome === "accepted" || parsed?.outcome === "partial") {
        form.reset();
        attemptRef.current = null;
        setCanRetry(false);
        setFormState(parsed.outcome === "partial" ? "partial" : "sent");
        setNotice(parsed.outcome === "partial"
          ? "Your message was accepted for delivery, but the newsletter preference could not be confirmed. You do not need to resend your message."
          : optedIn
            ? "Your message was accepted for delivery. Your newsletter preference was processed subject to existing unsubscribe settings."
            : "Your message was accepted for delivery.");
      } else if (parsed?.outcome === "rejected") {
        if (attempt.uncertain || parsed.code === "idempotency_conflict") {
          hold(attempt, "The earlier message may still have been accepted. " + rejectedMessage(parsed.code),
            parsed.code === "idempotency_conflict");
        } else {
          attemptRef.current = null;
          setNotice(rejectedMessage(parsed.code));
          setFormState("error");
        }
      } else {
        hold(attempt, "We could not confirm whether your message was accepted. Your message is preserved. You can retry this same attempt manually; starting a new message could send a duplicate.");
      }
    } catch {
      const attempt = attemptRef.current;
      if (attempt) hold(attempt, "We could not confirm whether your message was accepted. Your message is preserved. You can retry this same attempt manually; starting a new message could send a duplicate.");
      else {
        setNotice("The form could not start a submission. Please try again.");
        setFormState("error");
      }
    } finally {
      inFlight.current = false;
    }
  }

  function startNewAttempt() {
    if (inFlight.current || !attemptRef.current?.uncertain) return;
    if (!window.confirm("The previous message may already have been accepted. Editing and sending as a new message can send a duplicate. Continue?")) return;
    attemptRef.current = null;
    setCanRetry(false);
    setNotice("");
    setFormState("idle");
  }

  const isSending = formState === "sending";
  const isHeld = formState === "hold";

  return (
    <PageShell>
      <PageIntro pill="Contact" title="Send a Note" />
      <section className="doc-section">
        <p className="doc-section-text">
          I’m building LifeEducation in public because the target matters too much to hide the weak spots. If you see a hole in the logic, a better example, or something that needs to be said more plainly, send it.
        </p>

        <form style={formStyle} onSubmit={handleSubmit}>
          <fieldset disabled={isHeld || isSending} style={{ ...formStyle, border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <div style={hiddenFieldStyle} aria-hidden="true">
            <label htmlFor="website">Website</label>
            <input id="website" name="website" tabIndex={-1} autoComplete="off" />
          </div>

          <div style={fieldStyle}>
            <label style={labelStyle} htmlFor="name">Name</label>
            <input id="name" name="name" type="text" autoComplete="name" required maxLength={120} style={controlStyle} />
          </div>

          <div style={fieldStyle}>
            <label style={labelStyle} htmlFor="email">Email</label>
            <input id="email" name="email" type="email" autoComplete="email" required maxLength={180} style={controlStyle} />
          </div>

          <div style={fieldStyle}>
            <label style={labelStyle} htmlFor="subject">Subject</label>
            <input id="subject" name="subject" type="text" maxLength={160} style={controlStyle} />
          </div>

          <div style={fieldStyle}>
            <label style={labelStyle} htmlFor="message">Message</label>
            <textarea id="message" name="message" required maxLength={4000} rows={8} style={textareaStyle} />
          </div>

          <label style={checkboxRowStyle}>
            <input type="checkbox" name="subscribe" value="yes" style={checkboxStyle} />
            <span style={checkboxTextStyle}>Also send me new LifeEducation posts by email.</span>
          </label>

          </fieldset>
          <button className="why-button" type="submit" disabled={isSending || (isHeld && !canRetry)}>
            {isSending ? "Sending..." : isHeld ? "Retry same message" : "Send note"}
          </button>
          {isHeld && (
            <button className="why-button" type="button" onClick={startNewAttempt}>Edit and send as a new message</button>
          )}

        </form>
        <div aria-live="polite" style={{ marginTop: formState === "idle" || formState === "sending" ? 0 : "1rem", maxWidth: "760px" }}>
          {formState === "sent" && <p style={statusStyle}>{notice}</p>}
          {(formState === "partial" || formState === "hold") && <p style={warningStatusStyle}>{notice}</p>}
          {formState === "error" && <p style={errorStatusStyle}>{notice}</p>}
        </div>
      </section>
    </PageShell>
  );
}
