import type { APIRoute } from "astro";
import { getNewsletterDb } from "../../../db";
import {
  isPlausibleEmail,
  hashIp,
  normalizeEmail,
} from "../../../lib/newsletter/email";
import { resolveSignupLang } from "../../../lib/newsletter/lang";
import { startSignup } from "../../../lib/newsletter/queries";
import { ORIGIN, strings } from "../../../lib/newsletter/strings";
import { renderConfirmationEmail } from "../../../lib/newsletter/templates";
// Worker bindings and secrets. `Astro.locals.runtime.env` was removed in
// Astro 6; this is the supported way to reach them, and the same import
// src/db/index.ts uses.
import { env } from "cloudflare:workers";
import { mailerFromEnv } from "../../../lib/newsletter/ses";
import { verifyTurnstile } from "../../../lib/newsletter/turnstile";
import { generateToken } from "../../../lib/newsletter/tokens";
import { clientIpFrom } from "../../../lib/newsletter/client-ip";

// Server-rendered: this route writes to D1 and must run per request.
export const prerender = false;

/**
 * Begin a newsletter signup (double opt-in).
 *
 * Accepts both a JSON body (from the enhanced form) and a urlencoded body
 * (from the same form with JavaScript unavailable), and answers in kind: JSON
 * for fetch, a redirect for a plain form POST. NewsletterForm.astro works
 * either way.
 *
 * The response is deliberately IDENTICAL for a new signup, a repeat signup, an
 * address already subscribed, and a suppressed address. The form is public, so
 * a response that distinguished them would let anyone test whether a given
 * address is on the list.
 */
export const POST: APIRoute = async ({ request }) => {
  // Read from the request, not from Astro's `clientAddress` — see
  // lib/newsletter/client-ip.ts for why that getter cannot be touched here.
  const clientIp = clientIpFrom(request);

  const contentType = request.headers.get("content-type") ?? "";
  const wantsJson =
    contentType.includes("application/json") ||
    (request.headers.get("accept") ?? "").includes("application/json");

  const fields: Record<string, string> = {};
  try {
    if (contentType.includes("application/json")) {
      const body = (await request.json()) as Record<string, unknown>;
      for (const [k, v] of Object.entries(body)) {
        if (typeof v === "string") fields[k] = v;
      }
    } else {
      const form = await request.formData();
      for (const [k, v] of form.entries()) {
        if (typeof v === "string") fields[k] = v;
      }
    }
  } catch {
    return respond(400, "signupError");
  }

  // Language is decided from the page the form was submitted from, never from
  // the posted field — see resolveSignupLang.
  const { lang, source: langSource } = resolveSignupLang(request, ORIGIN);

  // Honeypot: a field hidden from people and left empty by them. Anything that
  // fills it is automated. Answered with the success message rather than an
  // error, so a bot gets no signal to retry differently.
  if ((fields.website ?? "").trim().length > 0) {
    return respond(200, "signupOk");
  }

  const email = normalizeEmail(fields.email ?? "");
  if (!isPlausibleEmail(email)) {
    return respond(400, "signupInvalid");
  }

  const secrets = env as unknown as Record<string, unknown>;

  const human = await verifyTurnstile(
    fields["cf-turnstile-response"] ?? null,
    secrets.TURNSTILE_SECRET_KEY,
    clientIp,
  );
  if (!human) {
    // Not "signupInvalid": a failed challenge has nothing to do with the
    // address, and telling someone their correct email looks wrong sends
    // them editing a field that was never the problem. Turnstile fails on
    // real people often enough -- a stale token, a privacy extension, a
    // shared IP -- that this path has to be legible to them. It gives a bot
    // nothing either way; the honest message is just as opaque.
    return respond(400, "signupBotCheck");
  }

  try {
    const db = getNewsletterDb();

    // Salt the IP hash with a value that is not stored, so the column cannot
    // be used to group subscribers by network even with the salt in hand.
    const ipSalt = generateToken();
    const ip_hash = clientIp ? await hashIp(clientIp, ipSalt) : null;

    const outcome = await startSignup(db, {
      email,
      lang,
      lang_source: langSource,
      source: sourcePath(request),
      ip_hash,
      user_agent: (request.headers.get("user-agent") ?? "").slice(0, 300),
    });

    if (outcome.kind === "needs_confirmation") {
      const mail = renderConfirmationEmail(lang, outcome.confirmToken);
      const mailer = mailerFromEnv(secrets);
      const result = await mailer.send({
        to: email,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        // The confirmation email carries no unsubscribe link — the recipient
        // is not subscribed yet, and ignoring it is how you decline. SES still
        // wants a value for the header builder, so point at the site.
        unsubscribeUrl: `${ORIGIN}/newsletter/`,
      });

      if (!result.ok) {
        console.error(`[newsletter] confirmation send failed: ${result.error}`);
        // The row stays `pending` with a live token, so a retry from the form
        // reissues and resends rather than duplicating.
        return respond(502, "signupError");
      }
    }

    return respond(200, "signupOk");
  } catch (err) {
    console.error("[newsletter] signup failed", err);
    return respond(500, "signupError");
  }

  // -------------------------------------------------------------------------

  function respond(
    status: number,
    key: "signupOk" | "signupInvalid" | "signupBotCheck" | "signupError",
  ) {
    const message = strings(lang)[key];
    if (wantsJson) {
      return new Response(JSON.stringify({ ok: status < 400, message }), {
        status,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }
    // No-JS path: back to the newsletter page with the outcome in the query
    // string, which that page renders as a message.
    const base = lang === "en" ? "/en/newsletter/" : "/newsletter/";
    const state =
      status < 400
        ? "ok"
        : key === "signupInvalid"
          ? "invalid"
          : key === "signupBotCheck"
            ? "botcheck"
            : "error";
    return new Response(null, {
      status: 303,
      headers: { Location: `${base}?signup=${state}` },
    });
  }
};

/** The page a signup came from, for `subscribers.source`. */
function sourcePath(request: Request): string {
  const referer = request.headers.get("referer");
  if (!referer) return "unknown";
  try {
    const url = new URL(referer);
    return url.origin === ORIGIN ? url.pathname : "offsite";
  } catch {
    return "unknown";
  }
}

/**
 * Astro routes any method with no named export here, so GET/PUT/etc. land on
 * ALL and get a 405 with an Allow header rather than a bare 404.
 */
export const ALL: APIRoute = async () =>
  new Response("Method Not Allowed", {
    status: 405,
    headers: { Allow: "POST" },
  });
