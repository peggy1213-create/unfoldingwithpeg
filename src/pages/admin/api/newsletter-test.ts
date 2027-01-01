import type { APIRoute } from "astro";
// Worker bindings and secrets — see src/pages/api/newsletter/subscribe.ts for
// why this import, not `Astro.locals.runtime.env`, is how they're reached.
import { env } from "cloudflare:workers";
import { buildIssueBodyHtml, buildIssueBodyText } from "../../../lib/newsletter/issue-body";
import { mailerFromEnv } from "../../../lib/newsletter/ses";
import { personalize } from "../../../lib/newsletter/templates";
import { getNewsletterEntries } from "../../../utils/newsletter";
import type { Lang } from "../../../utils/i18n";

// Calls out to SES — must run server-side.
export const prerender = false;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Send one issue to a single address, to see it in a real inbox.
 *
 * Renders through the same builders as the build-time email body, with a
 * throwaway unsubscribe token, so the footer links go nowhere real. Touches no
 * campaign or delivery row. With `preview: true` it returns the HTML instead
 * of sending.
 *
 * Authorization is NOT checked here: see src/middleware.ts (/admin prefix).
 */
export const POST: APIRoute = async ({ request }) => {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json(400, { ok: false, error: "Invalid request body." });
  }

  const translationKey = typeof body.translationKey === "string" ? body.translationKey : "";
  const lang = body.lang === "en" ? "en" : body.lang === "zh-TW" ? "zh-TW" : null;
  const collection = body.collection;
  if (!translationKey || !lang || (collection !== "posts" && collection !== "issues")) {
    return json(400, { ok: false, error: "Missing issue or language." });
  }

  const entry = (await getNewsletterEntries(lang as Lang)).find(
    (e) => e.collection === collection && e.translationKey === translationKey,
  );
  if (!entry) {
    return json(404, { ok: false, error: "That issue has no published version in that language." });
  }

  const personalized = personalize(
    { html: buildIssueBodyHtml(entry), text: buildIssueBodyText(entry) },
    lang as Lang,
    "test-preview-token",
  );

  if (body.preview === true) {
    return json(200, { ok: true, subject: entry.subject, html: personalized.html });
  }

  const to = typeof body.to === "string" ? body.to.trim() : "";
  if (!EMAIL_RE.test(to)) {
    return json(400, { ok: false, error: "Enter a valid email address." });
  }

  const result = await mailerFromEnv(env as unknown as Record<string, unknown>).send({
    to,
    subject: `[TEST] ${entry.subject}`,
    html: personalized.html,
    text: personalized.text,
  });
  if (!result.ok) {
    return json(502, { ok: false, error: result.error ?? "SES refused the message." });
  }
  return json(200, { ok: true });
};

function json(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
