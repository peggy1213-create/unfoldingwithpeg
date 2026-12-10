import type { APIRoute } from "astro";
import { renderAdminEmail } from "../../../lib/admin/send-email";

// Renders only — never touches SES or D1 — but still needs the request body,
// so GET (which Astro would otherwise prerender) is not an option.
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

  const rendered = renderAdminEmail(subject, message);
  return json(200, { ok: true, html: rendered.html, text: rendered.text });
};

function json(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
