import type { APIRoute } from "astro";
// Worker bindings and secrets — see src/pages/api/newsletter/subscribe.ts for
// why this import, not `Astro.locals.runtime.env`, is how they're reached.
import { env } from "cloudflare:workers";
import { renderAdminEmail } from "../../../lib/admin/send-email";
import { isPlausibleEmail, normalizeEmail } from "../../../lib/newsletter/email";
import { mailerFromEnv } from "../../../lib/newsletter/ses";
import { ORIGIN } from "../../../lib/newsletter/strings";

// Writes nothing, but calls out to SES per request — must run server-side.
export const prerender = false;

/**
 * Send a one-off email through the site's SES sender.
 *
 * Authorization is NOT checked here: this route lives under /admin, which is
 * gated at the edge by Cloudflare Access (see the same arrangement for
 * /tracker/api). Anyone who can reach this route can already reach the admin
 * UI that calls it.
 */
export const POST: APIRoute = async ({ request }) => {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json(400, { ok: false, error: "Invalid request body." });
  }

  const to = normalizeEmail(typeof body.to === "string" ? body.to : "");
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const message = typeof body.body === "string" ? body.body.trim() : "";

  if (!isPlausibleEmail(to)) {
    return json(400, { ok: false, error: "Enter a valid recipient address." });
  }
  if (!subject) {
    return json(400, { ok: false, error: "Subject is required." });
  }
  if (!message) {
    return json(400, { ok: false, error: "Message is required." });
  }

  const secrets = env as unknown as Record<string, unknown>;
  const mailer = mailerFromEnv(secrets);
  const rendered = renderAdminEmail(subject, message);

  const result = await mailer.send({
    to,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    // Not a subscriber list send, so there is nothing real to point this at.
    // SES still requires a value for the List-Unsubscribe header it builds.
    unsubscribeUrl: `${ORIGIN}/`,
  });

  if (!result.ok) {
    console.error(`[admin] send failed: ${result.error}`);
    return json(502, { ok: false, error: result.error ?? "Send failed." });
  }

  return json(200, { ok: true, messageId: result.messageId });
};

function json(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
