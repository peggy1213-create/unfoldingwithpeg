import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { getNewsletterDb } from "../../../db";
import { isPlausibleEmail, normalizeEmail } from "../../../lib/newsletter/email";
import {
  hasSubscriberRow,
  saveCheckupReport,
} from "../../../lib/newsletter/queries";
import { renderCheckupReportEmail } from "../../../lib/newsletter/templates";
import { mailerFromEnv } from "../../../lib/newsletter/ses";
import type { Lang } from "../../../utils/i18n";
import { RESOURCES_PUBLIC } from "../../../utils/flags";

// Server-rendered: writes to D1 and sends mail, must run per request.
export const prerender = false;

const MAX_COURSE_NAME_LENGTH = 200;

/**
 * Save a Learning Transfer Check submission and email the person a link
 * back to it.
 *
 * Called from TrainingCheckupTool.astro's client script right after the
 * embedded NewsletterForm reports a successful subscribe — never directly by
 * a page load, so there is no form here and no Turnstile widget of its own.
 * That is also this route's only guard against abuse: see hasSubscriberRow()
 * in lib/newsletter/queries.ts for why a prior subscribe row is required
 * before this will touch the database or send anything.
 */
export const POST: APIRoute = async ({ request }) => {
  if (!RESOURCES_PUBLIC) return json(404, { ok: false });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json(400, { ok: false });
  }

  const email = normalizeEmail(typeof body.email === "string" ? body.email : "");
  if (!isPlausibleEmail(email)) {
    return json(400, { ok: false });
  }

  const lang: Lang = body.lang === "en" ? "en" : "zh-TW";
  const stakes: "routine" | "high" = body.stakes === "high" ? "high" : "routine";
  const courseName =
    typeof body.courseName === "string" && body.courseName.trim().length > 0
      ? body.courseName.trim().slice(0, MAX_COURSE_NAME_LENGTH)
      : null;

  const scores = ["q1", "q2", "q3", "q4"].map((key) => {
    const value = body[key];
    return typeof value === "number" && Number.isInteger(value)
      ? Math.max(0, Math.min(2, value))
      : null;
  });
  if (scores.some((s) => s === null)) {
    return json(400, { ok: false });
  }
  const [q1, q2, q3, q4] = scores as number[];

  try {
    const db = getNewsletterDb();

    // Requires a subscriber row for this address to already exist — see the
    // function's own doc comment for why this is the abuse guard here.
    if (!(await hasSubscriberRow(db, email))) {
      return json(400, { ok: false });
    }

    const token = await saveCheckupReport(db, {
      email,
      lang,
      courseName,
      stakes,
      q1,
      q2,
      q3,
      q4,
    });
    // Over the daily limit: nothing saved, nothing sent. The in-page unlock
    // and PDF still work, since neither depends on this request.
    if (token === null) {
      return json(429, { ok: false });
    }

    const mail = renderCheckupReportEmail(lang, token);
    const secrets = env as unknown as Record<string, unknown>;
    const mailer = mailerFromEnv(secrets);
    const result = await mailer.send({
      to: email,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
    });

    if (!result.ok) {
      console.error(`[checkup] report email failed: ${result.error}`);
      // The report is already saved; the in-page unlock still works. Only the
      // email itself failed, so this is a 502 rather than losing the report.
      return json(502, { ok: false });
    }

    return json(200, { ok: true });
  } catch (err) {
    console.error("[checkup] save failed", err);
    return json(500, { ok: false });
  }
};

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
