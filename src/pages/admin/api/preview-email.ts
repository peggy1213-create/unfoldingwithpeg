import type { APIRoute } from "astro";
// Worker bindings and secrets — see src/pages/api/newsletter/subscribe.ts for
// why this import, not `Astro.locals.runtime.env`, is how they're reached.
import { env } from "cloudflare:workers";
import { renderAdminEmail, resolvePersonalizedSend } from "../../../lib/admin/send-email";
import { applyPlaceholders, withEmailFallback } from "../../../lib/admin/personalize";

// Renders only — never touches SES — but still needs the request body, so
// GET (which Astro would otherwise prerender) is not an option. A
// personalized preview DOES read the Google Sheet (to validate it and show
// a real row), but still sends nothing.
export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json(400, { ok: false, error: "Invalid request body." });
  }

  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const message = typeof body.body === "string" ? body.body.trim() : "";

  if (!subject || !message) {
    return json(400, { ok: false, error: "Subject and message are required." });
  }

  if (body.mode === "personalized") {
    const sheetUrl = typeof body.sheetUrl === "string" ? body.sheetUrl.trim() : "";
    if (!sheetUrl) {
      return json(400, { ok: false, error: "Enter the Google Sheet's URL." });
    }
    try {
      const resolved = await resolvePersonalizedSend(
        {
          sheetUrl,
          sheetTab:
            typeof body.sheetTab === "string" ? body.sheetTab.trim() || undefined : undefined,
          emailColumn:
            typeof body.emailColumn === "string" ? body.emailColumn.trim() || undefined : undefined,
          subject,
          body: message,
        },
        env as unknown as Record<string, unknown>,
      );
      const sample = resolved.recipients[0];
      const sampleVars = withEmailFallback(sample.vars, sample.to);
      const rendered = renderAdminEmail(
        applyPlaceholders(subject, sampleVars),
        applyPlaceholders(message, sampleVars),
      );
      return json(200, {
        ok: true,
        html: rendered.html,
        text: rendered.text,
        personalized: true,
        sheetTitle: resolved.sheetTitle,
        headers: resolved.headers.filter(Boolean),
        recipientCount: resolved.recipients.length,
        sampleTo: sample.to,
      });
    } catch (err) {
      return json(400, {
        ok: false,
        error: err instanceof Error ? err.message : "Could not read that sheet.",
      });
    }
  }

  const rendered = renderAdminEmail(subject, message);
  return json(200, { ok: true, html: rendered.html, text: rendered.text });
};

function json(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
