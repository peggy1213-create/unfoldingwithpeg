import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { getNewsletterDb } from "../../db";
import { inquiries } from "../../db/newsletter-schema";
import { clientIpFrom } from "../../lib/newsletter/client-ip";
import { startSignup } from "../../lib/newsletter/queries";
import { renderReceiptEmail } from "../../lib/inquiry/receipt";
import { NEWSLETTER_PUBLIC } from "../../utils/flags";
import { resolveSignupLang } from "../../lib/newsletter/lang";
import { mailerFromEnv } from "../../lib/newsletter/ses";
import { ORIGIN, SENDER, confirmUrl } from "../../lib/newsletter/strings";
import { verifyTurnstile } from "../../lib/newsletter/turnstile";
import {
  TOPIC_LABELS,
  escapeHtml,
  parseInquiry,
} from "../../lib/inquiry/inquiry";
import { isMissingTable } from "../../lib/quiz/responses";

// Server-rendered: this route writes to D1 and sends mail per request.
export const prerender = false;

/**
 * Receive one "work with me" inquiry.
 *
 * Saved to D1 first, then emailed to Peggy, so a failed email never loses the
 * message (`notified` records whether SES took it). Same defences as the
 * newsletter signup: a honeypot and Turnstile. Answers JSON for the enhanced
 * form and a redirect for a plain POST.
 */
export const POST: APIRoute = async ({ request }) => {
  const clientIp = clientIpFrom(request);
  const contentType = request.headers.get("content-type") ?? "";
  const wantsJson =
    contentType.includes("application/json") ||
    (request.headers.get("accept") ?? "").includes("application/json");
  const { lang, source: langSource } = resolveSignupLang(request, ORIGIN);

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
    return respond(400, "error");
  }

  // Honeypot: answer "ok" so a bot gets no signal to retry differently.
  if ((fields.website ?? "").trim().length > 0) return respond(200, "ok");

  const inquiry = parseInquiry(fields);
  if (!inquiry) return respond(400, "invalid");

  const secrets = env as unknown as Record<string, unknown>;
  const human = await verifyTurnstile(
    fields["cf-turnstile-response"] ?? null,
    secrets.TURNSTILE_SECRET_KEY,
    clientIp,
  );
  if (!human) return respond(400, "botcheck");

  const id = crypto.randomUUID();
  const row = { id, ...inquiry, lang, notified: 0 };
  try {
    try {
      await getNewsletterDb().insert(inquiries).values(row);
    } catch (err) {
      // Migration 0008 may not be applied remotely yet: create the table and
      // retry once rather than lose an early inquiry (same approach as the quiz).
      if (!isMissingTable(err)) throw err;
      await ensureTable();
      await getNewsletterDb().insert(inquiries).values(row);
    }
  } catch (err) {
    console.error("[inquiry] insert failed", err);
    return respond(500, "error");
  }

  // Notify Peggy. Failure is logged, not shown: the inquiry is saved.
  try {
    const topic = TOPIC_LABELS[inquiry.topic];
    const e = escapeHtml;
    const text =
      `New inquiry from ${inquiry.name}\n\n` +
      `Email: ${inquiry.email}\n` +
      `Organization: ${inquiry.organization ?? "-"}\n` +
      `Topic: ${topic}\n` +
      `Language: ${lang}\n\n${inquiry.message}\n\n` +
      `Reply to ${inquiry.email} directly. Saved as ${id}.`;
    const html =
      `<p><strong>New inquiry from ${e(inquiry.name)}</strong></p>` +
      `<p>Email: <a href="mailto:${e(inquiry.email)}">${e(inquiry.email)}</a><br>` +
      `Organization: ${e(inquiry.organization ?? "-")}<br>` +
      `Topic: ${e(topic)}<br>Language: ${lang}</p>` +
      `<p style="white-space:pre-wrap">${e(inquiry.message)}</p>` +
      `<p style="color:#888">Reply to ${e(inquiry.email)} directly. Saved as ${id}.</p>`;

    const result = await mailerFromEnv(secrets).send({
      to: SENDER.replyTo,
      fromName: INQUIRY_FROM_NAME,
      subject: `[Inquiry] ${inquiry.name}: ${inquiry.topic}`,
      html,
      text,
    });
    if (result.ok) {
      await getNewsletterDb()
        .update(inquiries)
        .set({ notified: 1 })
        .where(eq(inquiries.id, id));
    } else {
      console.error(`[inquiry] notification failed: ${result.error}`);
    }
  } catch (err) {
    console.error("[inquiry] notification threw", err);
  }

  // Optional newsletter opt-in. Goes through the same double opt-in as the
  // signup form: a pending row, and nothing counts until they click the link in
  // the email. Failure here must not fail the inquiry, which is already saved.
  let newsletterAsked = false;
  let confirmLink: string | undefined;
  if (NEWSLETTER_PUBLIC && fields.newsletter === "1") {
    try {
      const outcome = await startSignup(getNewsletterDb(), {
        email: inquiry.email,
        lang,
        lang_source: langSource,
        source: "inquiry-form",
        ip_hash: null,
        user_agent: (request.headers.get("user-agent") ?? "").slice(0, 300),
      });
      newsletterAsked = true;
      if (outcome.kind === "needs_confirmation") {
        confirmLink = confirmUrl(outcome.confirmToken);
      }
    } catch (err) {
      console.error("[inquiry] newsletter signup failed", err);
    }
  }

  // Receipt to the visitor, carrying the newsletter confirmation link when
  // there is one. Sent after the inquiry is saved, so a failure only gets
  // logged. No unsubscribe header: this is a one-off reply, not list mail.
  try {
    const mail = renderReceiptEmail({ lang, inquiry, confirmUrl: confirmLink });
    const result = await mailerFromEnv(secrets).send({
      to: inquiry.email,
      fromName: INQUIRY_FROM_NAME,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
    });
    if (!result.ok) console.error(`[inquiry] receipt send failed: ${result.error}`);
  } catch (err) {
    console.error("[inquiry] receipt threw", err);
  }

  return respond(200, newsletterAsked ? "okNewsletter" : "ok");

  // -------------------------------------------------------------------------

  function respond(status: number, key: "ok" | "okNewsletter" | "invalid" | "botcheck" | "error") {
    const message = MESSAGES[lang === "en" ? "en" : "zh"][key];
    if (wantsJson) {
      return new Response(JSON.stringify({ ok: status < 400, message }), {
        status,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }
    const base = lang === "en" ? "/en/" : "/";
    return new Response(null, {
      status: 303,
      headers: { Location: `${base}?inquiry=${key === "okNewsletter" ? "ok" : key}#work-with-me` },
    });
  }
};

/** Display name for inquiry mail. The newsletter keeps "Peggy｜unfolding with Peg". */
const INQUIRY_FROM_NAME = "Studio Unfolding";

const MESSAGES = {
  zh: {
    ok: "感謝你的詢問，我會在 5 個工作天內回覆你。",
    okNewsletter: "感謝你的詢問，我會在 5 個工作天內回覆你。另外請到信箱點擊確認信中的連結，完成電子報訂閱。",
    invalid: "有欄位沒填好，請檢查姓名、Email 和訊息。",
    botcheck: "無法確認你是真人，請重新整理頁面再試一次。",
    error: "送出時出了問題，請稍後再試，或直接寄信到 hello@studiounfolding.cc。",
  },
  en: {
    ok: "Got it, thank you. I'll reply within 5 working days.",
    okNewsletter: "Got it, thank you. I'll reply within 5 working days. Also check your inbox and click the link in the confirmation email to finish subscribing.",
    invalid: "Something is missing. Please check your name, email and message.",
    botcheck: "We couldn't confirm you're human. Please refresh and try again.",
    error: "Something went wrong. Please try again, or email hello@studiounfolding.cc.",
  },
} as const;

async function ensureTable() {
  const d1 = (env as unknown as { NEWSLETTER_DB: D1Database }).NEWSLETTER_DB;
  await d1.batch([
    d1.prepare(
      "CREATE TABLE IF NOT EXISTS `inquiries` (`id` text PRIMARY KEY NOT NULL, `name` text NOT NULL, `email` text NOT NULL, `organization` text, `topic` text NOT NULL, `message` text NOT NULL, `lang` text NOT NULL, `notified` integer DEFAULT 0 NOT NULL, `created_at` text NOT NULL)",
    ),
    d1.prepare("CREATE INDEX IF NOT EXISTS `inquiries_created` ON `inquiries` (`created_at`)"),
  ]);
}

export const ALL: APIRoute = async () =>
  new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
