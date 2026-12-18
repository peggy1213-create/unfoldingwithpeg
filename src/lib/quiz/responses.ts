import { desc, eq } from "drizzle-orm";
import { getNewsletterDb } from "../../db";
import { quizResponses } from "../../db/newsletter-schema";

/** Drizzle wraps D1's error, so look through the `cause` chain too. */
export function isMissingTable(err: unknown): boolean {
  for (let e: unknown = err, i = 0; e && i < 5; e = (e as { cause?: unknown }).cause, i++) {
    if (String((e as Error).message ?? e).includes("no such table")) return true;
  }
  return false;
}

export type QuizRow = typeof quizResponses.$inferSelect;

/**
 * Every response to one quiz, newest first. Returns [] rather than throwing if
 * the table has not been created yet (no submission and no migration so far).
 */
export async function listResponses(quiz: string): Promise<QuizRow[]> {
  try {
    return await getNewsletterDb()
      .select()
      .from(quizResponses)
      .where(eq(quizResponses.quiz, quiz))
      .orderBy(desc(quizResponses.created_at));
  } catch (err) {
    if (isMissingTable(err)) return [];
    throw err;
  }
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
