import { desc, eq, getTableColumns } from "drizzle-orm";
import { env } from "cloudflare:workers";
import { getNewsletterDb } from "../../db";
import { quizResponses } from "../../db/newsletter-schema";
import { currentLabel } from "./manifestation";

/** Drizzle wraps D1's error, so look through the `cause` chain too. */
function errorMentions(err: unknown, needle: string): boolean {
  for (let e: unknown = err, i = 0; e && i < 5; e = (e as { cause?: unknown }).cause, i++) {
    if (String((e as Error).message ?? e).includes(needle)) return true;
  }
  return false;
}

export const isMissingTable = (err: unknown) => errorMentions(err, "no such table");
/** A column added by a later migration that the database hasn't had applied. */
export const isMissingColumn = (err: unknown) =>
  errorMentions(err, "no such column") || errorMentions(err, "has no column named");

export type QuizRow = typeof quizResponses.$inferSelect;

/**
 * Every response to one quiz, newest first. Returns [] if the table has not
 * been created yet (no submission and no migration so far).
 *
 * Checks which columns exist first rather than catching an error: SQLite
 * reads an unknown double-quoted column name as a string literal, so selecting
 * q1_other before migration 0009 is applied would silently return the text
 * "q1_other" instead of failing.
 */
export async function listResponses(quiz: string): Promise<QuizRow[]> {
  return (await readResponses(quiz)).map((r) => ({
    ...r,
    q1: currentLabel(r.q1),
    q2: currentLabel(r.q2),
    q3: currentLabel(r.q3),
    q4: currentLabel(r.q4),
    q5: currentLabel(r.q5),
  }));
}

async function readResponses(quiz: string): Promise<QuizRow[]> {
  const d1 = (env as unknown as { NEWSLETTER_DB: D1Database }).NEWSLETTER_DB;
  const info = await d1.prepare("PRAGMA table_info(quiz_responses)").all<{ name: string }>();
  const columns = new Set(info.results.map((c) => c.name));
  if (columns.size === 0) return [];

  const db = getNewsletterDb();
  if (columns.has("q1_other") && columns.has("q3_other")) {
    return db.select().from(quizResponses).where(eq(quizResponses.quiz, quiz)).orderBy(desc(quizResponses.created_at));
  }
  // Migration 0009 not applied yet: read the original columns, no typed text.
  const { q1_other: _a, q3_other: _b, ...base } = getTableColumns(quizResponses);
  const rows = await db.select(base).from(quizResponses).where(eq(quizResponses.quiz, quiz)).orderBy(desc(quizResponses.created_at));
  return rows.map((r) => ({ ...r, q1_other: null, q3_other: null }));
}

/** Count answers per option, in the order the options are listed. */
export function tally(rows: QuizRow[], key: keyof QuizRow, options: string[]) {
  const counts = new Map(options.map((o) => [o, 0]));
  for (const r of rows) {
    const v = r[key];
    if (typeof v === "string" && counts.has(v)) counts.set(v, counts.get(v)! + 1);
  }
  return [...counts.entries()].map(([option, count]) => ({ option, count }));
}
