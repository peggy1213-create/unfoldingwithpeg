import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { getNewsletterDb } from "../../../db";
import { quizResponses } from "../../../db/newsletter-schema";
import { QUIZ_ID, modeFor, parseAnswers } from "../../../lib/quiz/manifestation";
import { isMissingTable } from "../../../lib/quiz/responses";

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
    await getNewsletterDb().insert(quizResponses).values(row);
  } catch (err) {
    // The migration (migrations/newsletter/0005_add_quiz_responses.sql) may not
    // have been applied to the remote database yet. Create the table with the
    // same IF NOT EXISTS statements and retry once, so no early submission is
    // lost to a forgotten `wrangler d1 migrations apply`.
    if (!isMissingTable(err)) {
      console.error("[quiz] insert failed", err);
      return json(500, { ok: false });
    }
    try {
      await ensureTable();
      await getNewsletterDb().insert(quizResponses).values(row);
    } catch (retryErr) {
      console.error("[quiz] insert failed after creating table", retryErr);
      return json(500, { ok: false });
    }
  }

  return json(200, { ok: true });
};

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
