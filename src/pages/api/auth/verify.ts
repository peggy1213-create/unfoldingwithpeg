import type { APIRoute } from "astro";
import { getNewsletterDb } from "../../../db";
import { findActiveSubscriber, redeemCode } from "../../../lib/auth/codes";
import { sessionSecret, startSession } from "../../../lib/auth/session";
import { normalizeEmail } from "../../../lib/newsletter/email";
import { RESOURCES_PUBLIC } from "../../../utils/flags";

export const prerender = false;

/** Trade an emailed code for a sign-in cookie. */
export const POST: APIRoute = async ({ request, cookies, url }) => {
  if (!RESOURCES_PUBLIC) return json(404, { ok: false });
  const secret = sessionSecret();
  if (!secret) return json(503, { ok: false });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json(400, { ok: false });
  }

  const email = normalizeEmail(typeof body.email === "string" ? body.email : "");
  const code = typeof body.code === "string" ? body.code.replace(/\s/g, "") : "";
  if (!email || !/^\d{6}$/.test(code)) return json(400, { ok: false });

  try {
    const db = getNewsletterDb();
    if (!(await redeemCode(db, secret, email, code))) {
      return json(400, { ok: false });
    }
    // Checked again: they may have unsubscribed since the code was sent.
    const subscriber = await findActiveSubscriber(db, email);
    if (!subscriber) return json(400, { ok: false });

    await startSession(cookies, url, subscriber.id);
    return json(200, { ok: true });
  } catch (err) {
    console.error("[auth] verify failed", err);
    return json(500, { ok: false });
  }
};

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
