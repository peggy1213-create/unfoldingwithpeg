import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { getNewsletterDb } from "../../../db";
import { quizResponses } from "../../../db/newsletter-schema";
import { QUIZ_ID, modeFor, parseAnswers } from "../../../lib/quiz/manifestation";
import { isMissingColumn, isMissingTable } from "../../../lib/quiz/responses";

// Server-rendered: this route writes to D1 and must run per request.
export const prerender = false;

/**
 * Record one submission of the /manifestationquiz pre-workshop quiz in D1
 * (quiz_responses in newsletter-db).
 *
 * The page draws the participant's card in the browser whether or not this
 * succeeds, so a failed save never costs them their result; it only costs
 * Peggy one row, and the error is logged.
 *
 * Abuse handling is a honeypot plus strict validation (every answer must be
 * one of the listed options). There is nothing to gain from spamming it beyond
 * noise in the chart, and Cloudflare's WAF rate-limit rule can be pointed at
 * this path if that ever happens.
 */
export const POST: APIRoute = async ({ request }) => {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json(400, { ok: false });
  }

  // Honeypot: hidden from people, filled only by bots. Answer "ok" so a bot
  // gets no signal to retry differently.
  if (typeof body.website === "string" && body.website.trim().length > 0) {
    return json(200, { ok: true });
  }

  const answers = parseAnswers(body);
  if (!answers) return json(400, { ok: false });

  const row = {
    id: crypto.randomUUID(),
    quiz: QUIZ_ID,
    ...answers,
    mode: modeFor(answers.q4).id,
    created_at: new Date().toISOString(),
  };

  try {
    await insertRow(row);
  } catch (err) {
    console.error("[quiz] insert failed", err);
    return json(500, { ok: false });
  }

  return json(200, { ok: true });
};

type Row = typeof quizResponses.$inferInsert;

/**
 * Insert one response, tolerating a remote database that is behind the
 * migrations, so no submission is lost to a forgotten
 * `wrangler d1 migrations apply`:
 *
 * - no table yet (0005 not applied): create it with 0005's own IF NOT EXISTS
 *   statements, then retry.
 * - no q1_other / q3_other columns yet (0009 not applied): save the row
 *   without the typed 「其他」 text and log it. Deliberately NOT an ALTER here,
 *   which would make 0009 fail with "duplicate column" when it is applied.
 */
async function insertRow(row: Row, attempt = 0): Promise<void> {
  try {
    await getNewsletterDb().insert(quizResponses).values(row);
  } catch (err) {
    if (attempt < 2 && isMissingTable(err)) {
      await ensureTable();
      return insertRow(row, attempt + 1);
    }
    if (attempt < 2 && isMissingColumn(err)) {
      console.warn("[quiz] quiz_responses has no *_other columns (apply migration 0009); dropping typed text", {
        q1_other: row.q1_other,
        q3_other: row.q3_other,
      });
      const d1 = (env as unknown as { NEWSLETTER_DB: D1Database }).NEWSLETTER_DB;
      await d1
        .prepare(
          "INSERT INTO quiz_responses (id, quiz, nickname, q1, q2, q3, q4, q5, q6, mode, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(row.id, row.quiz, row.nickname ?? null, row.q1, row.q2, row.q3, row.q4, row.q5, row.q6 ?? null, row.mode, row.created_at)
        .run();
      return;
    }
    throw err;
  }
}

async function ensureTable() {
  const d1 = (env as unknown as { NEWSLETTER_DB: D1Database }).NEWSLETTER_DB;
  await d1.batch([
    d1.prepare(
      "CREATE TABLE IF NOT EXISTS `quiz_responses` (`id` text PRIMARY KEY NOT NULL, `quiz` text NOT NULL, `nickname` text, `q1` text NOT NULL, `q2` text NOT NULL, `q3` text NOT NULL, `q4` text NOT NULL, `q5` text NOT NULL, `q6` integer, `mode` text NOT NULL, `created_at` text NOT NULL)",
    ),
    d1.prepare(
      "CREATE INDEX IF NOT EXISTS `quiz_responses_quiz_created` ON `quiz_responses` (`quiz`,`created_at`)",
    ),
  ]);
}

function json(status: number, data: unknown) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
