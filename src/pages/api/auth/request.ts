import type { APIRoute } from "astro";
import { env, waitUntil } from "cloudflare:workers";
import { getNewsletterDb } from "../../../db";
import { findActiveSubscriber, issueCode } from "../../../lib/auth/codes";
import { sessionSecret } from "../../../lib/auth/session";
import { clientIpFrom } from "../../../lib/newsletter/client-ip";
import { isPlausibleEmail, normalizeEmail } from "../../../lib/newsletter/email";
import { mailerFromEnv } from "../../../lib/newsletter/ses";
import { renderSignInCodeEmail } from "../../../lib/newsletter/templates";
import { verifyTurnstile } from "../../../lib/newsletter/turnstile";
import type { Lang } from "../../../utils/i18n";
import { RESOURCES_PUBLIC } from "../../../utils/flags";

export const prerender = false;

/**
 * Email a sign-in code to a subscriber.
 *
 * The answer is the same whether or not the address is on the list, and the
 * work happens after the response, so neither the body nor the timing reveals
 * who is subscribed.
 */
export const POST: APIRoute = async ({ request }) => {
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
  if (!isPlausibleEmail(email)) return json(400, { ok: false, error: "email" });

  const secrets = env as unknown as Record<string, unknown>;
  const human = await verifyTurnstile(
    typeof body.turnstile === "string" ? body.turnstile : null,
    secrets.TURNSTILE_SECRET_KEY,
    clientIpFrom(request),
  );
  if (!human) return json(400, { ok: false, error: "bot" });

  const lang: Lang = body.lang === "en" ? "en" : "zh-TW";

  waitUntil(
    (async () => {
      const db = getNewsletterDb();
      if (!(await findActiveSubscriber(db, email))) return;
      const code = await issueCode(db, secret, email);
      if (!code) return;

      // `astro dev` has no mail credentials: print the code instead.
      if (import.meta.env.DEV) {
        console.log(`[auth] sign-in code for ${email}: ${code}`);
        return;
      }

      const mail = renderSignInCodeEmail(lang, code);
      const result = await mailerFromEnv(secrets).send({
        to: email,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
      });
      if (!result.ok) console.error(`[auth] code email failed: ${result.error}`);
    })().catch((err) => console.error("[auth] code request failed", err)),
  );

  return json(200, { ok: true });
};

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
