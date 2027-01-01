import type { APIRoute } from "astro";
// Worker bindings and secrets — see src/pages/api/newsletter/subscribe.ts for
// why this import, not `Astro.locals.runtime.env`, is how they're reached.
import { env } from "cloudflare:workers";
import { buildIssueBodyHtml, buildIssueBodyText } from "../../../lib/newsletter/issue-body";
import { mailerFromEnv } from "../../../lib/newsletter/ses";
import { personalize } from "../../../lib/newsletter/templates";
import { applyEmailCopy, emailCopyKey, getEmailCopies, getNewsletterEntries, type NewsletterEntry } from "../../../utils/newsletter";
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
/**
 * The issue's email as a standalone HTML document, for the admin's preview
 * iframe and its "open in new tab" link.
 *
 * Served with `Content-Security-Policy: sandbox` so nothing in the email can
 * run script or reach the admin's origin, whichever way it is opened.
 */
/** The entry as its email will show it: an email copy's wording replaces the post's. */
async function emailEntry(lang: Lang, collection: string, key: string): Promise<NewsletterEntry | null> {
  const base = (await getNewsletterEntries(lang, { includeScheduled: true })).find(
    (e) => e.collection === collection && e.translationKey === key,
  );
  if (!base) return null;
  return applyEmailCopy(base, (await getEmailCopies()).get(emailCopyKey(base.collection, key, lang)));
}

export const GET: APIRoute = async ({ url }) => {
  const translationKey = url.searchParams.get("key") ?? "";
  const lang = url.searchParams.get("lang") === "en" ? "en" : url.searchParams.get("lang") === "zh-TW" ? "zh-TW" : null;
  const collection = url.searchParams.get("collection");
  if (!translationKey || !lang || (collection !== "posts" && collection !== "issues")) {
    return new Response("Missing issue or language.", { status: 400 });
  }
  const entry = await emailEntry(lang as Lang, collection, translationKey);
  if (!entry) return new Response("No published version in that language.", { status: 404 });

  const { html } = personalize(
    { html: buildIssueBodyHtml(entry), text: "" },
    lang as Lang,
    "test-preview-token",
  );
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "sandbox; default-src 'none'; img-src https: data:; style-src 'unsafe-inline'",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
};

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

  // An unsaved draft from the editor arrives already rendered (by the same
  // builders, in the browser), so the Worker only swaps the footer in. That
  // keeps Markdown rendering and style inlining off the Worker's CPU budget.
  const draft = body.draft as { subject?: unknown; html?: unknown; text?: unknown } | undefined;
  let subject: string;
  let base: { html: string; text: string };
  if (draft) {
    if (
      typeof draft.subject !== "string" ||
      typeof draft.html !== "string" ||
      typeof draft.text !== "string" ||
      draft.html.length > 400_000 ||
      draft.text.length > 200_000
    ) {
      return json(400, { ok: false, error: "The draft is missing or too large." });
    }
    subject = draft.subject;
    base = { html: draft.html, text: draft.text };
  } else {
    const entry = await emailEntry(lang as Lang, collection, translationKey);
    if (!entry) {
      return json(404, { ok: false, error: "That issue has no published version in that language." });
    }
    subject = entry.subject;
    base = { html: buildIssueBodyHtml(entry), text: buildIssueBodyText(entry) };
  }

  const personalized = personalize(base, lang as Lang, "test-preview-token");

  if (body.preview === true) {
    return json(200, { ok: true, subject, html: personalized.html });
  }

  const to = typeof body.to === "string" ? body.to.trim() : "";
  if (!EMAIL_RE.test(to)) {
    return json(400, { ok: false, error: "Enter a valid email address." });
  }

  const result = await mailerFromEnv(env as unknown as Record<string, unknown>).send({
    to,
    subject: `[TEST] ${subject}`,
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
