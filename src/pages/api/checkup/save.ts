import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { getNewsletterDb } from "../../../db";
import { clientIpFrom } from "../../../lib/newsletter/client-ip";
import { isPlausibleEmail, normalizeEmail } from "../../../lib/newsletter/email";
import { saveCheckupReport, startSignup } from "../../../lib/newsletter/queries";
import { mailerFromEnv, type Mailer } from "../../../lib/newsletter/ses";
import { ORIGIN, strings } from "../../../lib/newsletter/strings";
import {
  renderCheckupReportEmail,
  renderConfirmationEmail,
} from "../../../lib/newsletter/templates";
import { verifyTurnstile } from "../../../lib/newsletter/turnstile";
import type { Lang } from "../../../utils/i18n";
import { NEWSLETTER_PUBLIC, RESOURCES_PUBLIC } from "../../../utils/flags";

// Server-rendered: writes to D1 and sends mail, must run per request.
export const prerender = false;

const MAX_COURSE_NAME_LENGTH = 200;

/**
 * Save a Learning Transfer Check submission, email the person a link back to
 * it and, only if they ticked the box, start a newsletter signup.
 *
 * Posted by the email form on the result screen (NewsletterForm with its own
 * `action`; TrainingCheckupTool.astro adds the answers). Same defences as the
 * newsletter signup: a honeypot and Turnstile, plus a daily limit per address
 * in saveCheckupReport(). The two emails are independent: a failure in one is
 * logged and does not stop the other or the in-page unlock.
 */
export const POST: APIRoute = async ({ request }) => {
  if (!RESOURCES_PUBLIC) return json(404, { ok: false });

  const fields: Record<string, string> = {};
  try {
    for (const [k, v] of (await request.formData()).entries()) {
      if (typeof v === "string") fields[k] = v;
    }
  } catch {
    return json(400, { ok: false });
  }

  const lang: Lang = fields.lang === "en" ? "en" : "zh-TW";
  const t = strings(lang);

  // Honeypot: answer "ok" so a bot gets no signal to retry differently.
  if ((fields.website ?? "").trim().length > 0) return json(200, { ok: true });

  const email = normalizeEmail(fields.email ?? "");
  if (!isPlausibleEmail(email)) {
    return json(400, { ok: false, message: t.signupInvalid });
  }

  const scores = ["q1", "q2", "q3", "q4"].map((key) => fields[key] ?? "");
  if (!scores.every((s) => /^[012]$/.test(s))) {
    return json(400, { ok: false, message: t.signupError });
  }
  const [q1, q2, q3, q4] = scores.map(Number);

  const secrets = env as unknown as Record<string, unknown>;
  const human = await verifyTurnstile(
    fields["cf-turnstile-response"] ?? null,
    secrets.TURNSTILE_SECRET_KEY,
    clientIpFrom(request),
  );
  if (!human) return json(400, { ok: false, message: t.signupBotCheck });

  const mailer = mailerFromEnv(secrets);
  let emailed = false;
  try {
    // Null when over the daily limit: nothing saved, nothing sent. The in-page
    // unlock and PDF still work.
    const token = await saveCheckupReport(getNewsletterDb(), {
      email,
      lang,
      courseName: (fields.courseName ?? "").trim().slice(0, MAX_COURSE_NAME_LENGTH) || null,
      stakes: fields.stakes === "high" ? "high" : "routine",
      q1,
      q2,
      q3,
      q4,
    });
    if (token !== null) {
      const mail = renderCheckupReportEmail(lang, token);
      const result = await mailer.send({ to: email, ...mail });
      emailed = result.ok;
      if (!result.ok) console.error(`[checkup] report email failed: ${result.error}`);
    }
  } catch (err) {
    console.error("[checkup] save failed", err);
    return json(500, { ok: false, message: t.signupError });
  }

  const newsletter =
    NEWSLETTER_PUBLIC &&
    fields.newsletter === "1" &&
    (await signUp(email, lang, request, mailer));

  return json(200, { ok: true, emailed, newsletter });
};

/**
 * Double opt-in, as on the newsletter form: nothing counts until they click
 * the link. Returns true for every outcome that is not a failure, so the reply
 * never reveals whether an address is already on the list.
 */
async function signUp(
  email: string,
  lang: Lang,
  request: Request,
  mailer: Mailer,
): Promise<boolean> {
  try {
    const outcome = await startSignup(getNewsletterDb(), {
      email,
      lang,
      lang_source: "page",
      source: `${lang === "en" ? "/en" : ""}/resources/training-effectiveness-check/`,
      ip_hash: null,
      user_agent: (request.headers.get("user-agent") ?? "").slice(0, 300),
    });
    if (outcome.kind !== "needs_confirmation") return true;

    const mail = renderConfirmationEmail(lang, outcome.confirmToken);
    const result = await mailer.send({
      to: email,
      ...mail,
      unsubscribeUrl: `${ORIGIN}/newsletter/`,
    });
    if (!result.ok) console.error(`[checkup] confirmation send failed: ${result.error}`);
    return result.ok;
  } catch (err) {
    console.error("[checkup] newsletter signup failed", err);
    return false;
  }
}

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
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
