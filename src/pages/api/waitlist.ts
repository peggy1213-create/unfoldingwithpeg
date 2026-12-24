import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { getNewsletterDb } from "../../db";
import { waitlist } from "../../db/newsletter-schema";
import { escapeHtml } from "../../lib/inquiry/inquiry";
import { AUDIENCES, NOTE_MAX, type Audience } from "../../lib/learning-check/content";
import { clientIpFrom } from "../../lib/newsletter/client-ip";
import { isPlausibleEmail, normalizeEmail } from "../../lib/newsletter/email";
import { mailerFromEnv } from "../../lib/newsletter/ses";
import { SENDER } from "../../lib/newsletter/strings";
import { verifyTurnstile } from "../../lib/newsletter/turnstile";
import { isMissingTable } from "../../lib/quiz/responses";
import { LEARNING_CHECK_PUBLIC } from "../../utils/flags";

// Server-rendered: writes to D1 and sends mail per request.
export const prerender = false;

const MESSAGES = {
  ok: "收到了，謝謝你！有消息我會先通知你。",
  invalid: "這個 Email 看起來不正確，請再檢查一次。",
  botcheck: "無法確認你是真人，請再試一次。",
  error: "送出時出了問題，請稍後再試，或寄信到 hello@studiounfolding.cc。",
} as const;

/**
 * Join the waitlist for the paid pilot, from the form on /learning-check/.
 *
 * Saved to D1, then emailed to Peggy so she sees sign-ups without opening the
 * database. Signing up again with the same address updates the row. It never
 * touches the newsletter list: the form promises that.
 */
export const POST: APIRoute = async ({ request }) => {
  if (!LEARNING_CHECK_PUBLIC) return new Response("Not found", { status: 404 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return respond(400, "error");
  }
  const field = (key: string) => {
    const value = body?.[key];
    return typeof value === "string" ? value.trim() : "";
  };

  // Honeypot: answer "ok" so a bot gets no signal to retry differently.
  if (field("website")) return respond(200, "ok");

  const email = normalizeEmail(field("email"));
  const audience = field("audience") as Audience;
  const note = field("note").slice(0, NOTE_MAX) || null;
  if (!isPlausibleEmail(email)) return respond(400, "invalid");
  if (!AUDIENCES.includes(audience)) return respond(400, "error");

  const secrets = env as unknown as Record<string, unknown>;
  const human = await verifyTurnstile(
    field("cf-turnstile-response") || null,
    secrets.TURNSTILE_SECRET_KEY,
    clientIpFrom(request),
  );
  if (!human) return respond(400, "botcheck");

  const save = () =>
    getNewsletterDb()
      .insert(waitlist)
      .values({ id: crypto.randomUUID(), email, audience, note })
      .onConflictDoUpdate({ target: waitlist.email, set: { audience, note } });
  try {
    try {
      await save();
    } catch (err) {
      // Migration 0010 may not be applied remotely yet: create the table and
      // retry once rather than lose a sign-up (same approach as inquiries).
      if (!isMissingTable(err)) throw err;
      await ensureTable();
      await save();
    }
  } catch (err) {
    console.error("[waitlist] save failed", err);
    return respond(500, "error");
  }

  // Failure is logged, not shown: the sign-up is saved.
  try {
    const who = audience === "trainer" ? "講師 / L&D" : "個人學習者";
    const lines = [`Email: ${email}`, `身分: ${who}`, `最希望解決: ${note ?? "-"}`];
    const result = await mailerFromEnv(secrets).send({
      to: SENDER.replyTo,
      fromName: "Studio Unfolding",
      subject: `[Waitlist] ${who}`,
      text: lines.join("\n"),
      html: lines.map((l) => `<p style="white-space:pre-wrap">${escapeHtml(l)}</p>`).join(""),
    });
    if (!result.ok) console.error(`[waitlist] notification failed: ${result.error}`);
  } catch (err) {
    console.error("[waitlist] notification threw", err);
  }

  return respond(200, "ok");
};

function respond(status: number, key: keyof typeof MESSAGES) {
  return new Response(JSON.stringify({ ok: status < 400, message: MESSAGES[key] }), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

async function ensureTable() {
  const d1 = (env as unknown as { NEWSLETTER_DB: D1Database }).NEWSLETTER_DB;
  await d1.batch([
    d1.prepare(
      "CREATE TABLE IF NOT EXISTS `waitlist` (`id` text PRIMARY KEY NOT NULL, `email` text NOT NULL, `audience` text NOT NULL, `note` text, `created_at` text NOT NULL)",
    ),
    d1.prepare("CREATE UNIQUE INDEX IF NOT EXISTS `waitlist_email_unique` ON `waitlist` (`email`)"),
  ]);
}

export const ALL: APIRoute = async () =>
  new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
