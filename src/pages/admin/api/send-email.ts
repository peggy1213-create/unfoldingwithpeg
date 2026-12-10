import type { APIRoute } from "astro";
// Worker bindings and secrets — see src/pages/api/newsletter/subscribe.ts for
// why this import, not `Astro.locals.runtime.env`, is how they're reached.
import { env } from "cloudflare:workers";
import { getNewsletterDb } from "../../../db";
import {
  ADMIN_EMAIL_MAX_RECIPIENTS,
  parseRecipients,
  renderAdminEmail,
} from "../../../lib/admin/send-email";
import {
  createScheduledAdminEmail,
  listAdminEmails,
  type AdminEmailResult,
} from "../../../lib/admin/queries";
import { mailerFromEnv } from "../../../lib/newsletter/ses";
import { ORIGIN } from "../../../lib/newsletter/strings";

// Writes to D1 and calls out to SES — must run server-side.
export const prerender = false;

/**
 * Authorization is NOT checked here: this route lives under /admin, gated at
 * the edge by Cloudflare Access and, independently, by the password check in
 * src/middleware.ts. Anyone who reaches this route can already reach the
 * admin UI that calls it.
 */
export const POST: APIRoute = async ({ request }) => {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json(400, { ok: false, error: "Invalid request body." });
  }

  const { addresses, invalid } = parseRecipients(
    typeof body.to === "string" ? body.to : "",
  );
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const message = typeof body.body === "string" ? body.body.trim() : "";
  // Empty/blank means "send now" — the UI leaves the field blank by default.
  const scheduledAtRaw =
    typeof body.scheduledAt === "string" ? body.scheduledAt.trim() : "";

  if (invalid.length > 0) {
    return json(400, {
      ok: false,
      error: `Not a valid address: ${invalid.slice(0, 3).join(", ")}${invalid.length > 3 ? ", …" : ""}`,
    });
  }
  if (addresses.length === 0) {
    return json(400, { ok: false, error: "Enter at least one recipient." });
  }
  if (addresses.length > ADMIN_EMAIL_MAX_RECIPIENTS) {
    return json(400, {
      ok: false,
      error: `Too many recipients (${addresses.length}) — ${ADMIN_EMAIL_MAX_RECIPIENTS} is the most one send can carry.`,
    });
  }
  if (!subject) {
    return json(400, { ok: false, error: "Subject is required." });
  }
  if (!message) {
    return json(400, { ok: false, error: "Message is required." });
  }

  let scheduledAtMs: number | null = null;
  if (scheduledAtRaw) {
    scheduledAtMs = Date.parse(scheduledAtRaw);
    if (Number.isNaN(scheduledAtMs)) {
      return json(400, { ok: false, error: "That send time isn't valid." });
    }
  }

  // A couple of minutes in the past is "now" (the datetime picker's minute
  // granularity plus however long the request took to arrive); anything
  // further back is almost certainly a timezone mix-up worth surfacing
  // rather than silently sending immediately.
  const now = Date.now();
  const isFuture = scheduledAtMs !== null && scheduledAtMs > now + 60_000;
  if (scheduledAtMs !== null && !isFuture && scheduledAtMs < now - 2 * 60_000) {
    return json(400, { ok: false, error: "That send time is in the past." });
  }

  if (isFuture && scheduledAtMs !== null) {
    try {
      const db = getNewsletterDb();
      const id = crypto.randomUUID();
      await createScheduledAdminEmail(db, {
        id,
        recipients: addresses,
        subject,
        body: message,
        scheduledAt: new Date(scheduledAtMs).toISOString(),
      });
      return json(200, { ok: true, scheduled: true, id });
    } catch (err) {
      console.error("[admin] failed to schedule email", err);
      return json(500, { ok: false, error: "Could not schedule the email." });
    }
  }

  // Send now: one mailer.send() per recipient, same as the scheduled tick,
  // so an immediate send and a scheduled one behave identically.
  const secrets = env as unknown as Record<string, unknown>;
  const mailer = mailerFromEnv(secrets);
  const rendered = renderAdminEmail(subject, message);
  const results: AdminEmailResult[] = [];

  for (const to of addresses) {
    const result = await mailer.send({
      to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      // Not a subscriber-list send, so there is nothing real to point this
      // at. SES still requires a value for the List-Unsubscribe header it
      // builds.
      unsubscribeUrl: `${ORIGIN}/`,
    });
    results.push({
      to,
      ok: result.ok,
      error: result.ok ? undefined : result.error,
    });
    if (!result.ok) console.error(`[admin] send to ${to} failed: ${result.error}`);
  }

  const sentCount = results.filter((r) => r.ok).length;
  if (sentCount === 0) {
    return json(502, {
      ok: false,
      error: results[0]?.error ?? "Send failed.",
      results,
    });
  }

  return json(200, { ok: true, scheduled: false, results });
};

/** For the admin page's "Scheduled & recent" list. */
export const GET: APIRoute = async () => {
  const db = getNewsletterDb();
  const rows = await listAdminEmails(db);
  return json(
    200,
    rows.map((row) => ({
      id: row.id,
      recipients: safeParse(row.recipients, [] as string[]),
      subject: row.subject,
      status: row.status,
      scheduledAt: row.scheduled_at,
      sentAt: row.sent_at,
      results: row.result_json ? safeParse(row.result_json, []) : null,
    })),
  );
};

function safeParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function json(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
