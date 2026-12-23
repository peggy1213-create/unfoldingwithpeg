/**
 * Issuing and checking the 6-digit sign-in codes.
 *
 * Limits, per email address: a code lasts 10 minutes and allows 5 guesses, a
 * new one can be sent once a minute and 5 times a day.
 */
import { and, eq, gt, lt, lte, or, sql } from "drizzle-orm";
import type { getNewsletterDb } from "../../db";
import { loginCodes, subscribers } from "../../db/newsletter-schema";
import { timingSafeEqual } from "../newsletter/tokens";
import { sign } from "./session";

type Db = ReturnType<typeof getNewsletterDb>;

export const CODE_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const RESEND_SECONDS = 60;
const MAX_SENDS_PER_DAY = 5;

/** Only confirmed, current subscribers can sign in. */
export async function findActiveSubscriber(db: Db, email: string) {
  const [row] = await db
    .select({ id: subscribers.id })
    .from(subscribers)
    .where(and(eq(subscribers.email, email), eq(subscribers.status, "active")))
    .limit(1);
  return row ?? null;
}

/** Uniform over 000000–999999: values that would skew the modulo are redrawn. */
function randomCode(): string {
  const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  const draw = new Uint32Array(1);
  do crypto.getRandomValues(draw);
  while (draw[0] >= limit);
  return String(draw[0] % 1_000_000).padStart(6, "0");
}

const hashCode = (secret: string, email: string, code: string) =>
  sign(secret, `code:${email}:${code}`);

/** A new code to email, or null when this address has asked too often. */
export async function issueCode(
  db: Db,
  secret: string,
  email: string,
): Promise<string | null> {
  const now = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  const dayAgo = iso(now - 24 * 60 * 60 * 1000);

  const code = randomCode();
  const fresh = {
    code_hash: await hashCode(secret, email, code),
    expires_at: iso(now + CODE_MINUTES * 60 * 1000),
    attempts: 0,
    sent_at: iso(now),
  };

  // One statement, so two requests at once cannot both get past the limits.
  const written = await db
    .insert(loginCodes)
    .values({ email, ...fresh, sends: 1, window_started_at: iso(now) })
    .onConflictDoUpdate({
      target: loginCodes.email,
      set: {
        ...fresh,
        sends: sql`CASE WHEN ${loginCodes.window_started_at} <= ${dayAgo} THEN 1 ELSE ${loginCodes.sends} + 1 END`,
        window_started_at: sql`CASE WHEN ${loginCodes.window_started_at} <= ${dayAgo} THEN ${iso(now)} ELSE ${loginCodes.window_started_at} END`,
      },
      setWhere: and(
        lte(loginCodes.sent_at, iso(now - RESEND_SECONDS * 1000)),
        or(
          lt(loginCodes.sends, MAX_SENDS_PER_DAY),
          lte(loginCodes.window_started_at, dayAgo),
        ),
      ),
    })
    .returning({ email: loginCodes.email });

  return written.length > 0 ? code : null;
}

/** True once, for the right code, within its lifetime and guess limit. */
export async function redeemCode(
  db: Db,
  secret: string,
  email: string,
  code: string,
): Promise<boolean> {
  // Count the guess before comparing, so parallel guesses are all counted.
  const [row] = await db
    .update(loginCodes)
    .set({ attempts: sql`${loginCodes.attempts} + 1` })
    .where(
      and(
        eq(loginCodes.email, email),
        lt(loginCodes.attempts, MAX_ATTEMPTS),
        gt(loginCodes.expires_at, new Date().toISOString()),
      ),
    )
    .returning({ code_hash: loginCodes.code_hash });
  if (!row) return false;
  if (!timingSafeEqual(row.code_hash, await hashCode(secret, email, code))) {
    return false;
  }

  // Spent. The row stays, so the daily send count survives a sign-in.
  const spent = await db
    .update(loginCodes)
    .set({ expires_at: new Date(0).toISOString() })
    .where(
      and(
        eq(loginCodes.email, email),
        eq(loginCodes.code_hash, row.code_hash),
        gt(loginCodes.expires_at, new Date().toISOString()),
      ),
    )
    .returning({ email: loginCodes.email });
  return spent.length > 0;
}
