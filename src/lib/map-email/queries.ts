/**
 * Storage for "send me this map" (see `mapEmails` in the newsletter schema).
 *
 * Anyone can type anyone's address into that box, so sending is limited per
 * address, per sender and in total, and an address can refuse all further mail.
 */
import { and, eq, inArray, isNotNull, lt, lte, ne, or, sql } from "drizzle-orm";
import type { getNewsletterDb } from "../../db";
import { mapEmailBlocks, mapEmails, subscribers } from "../../db/newsletter-schema";
import type { Lang } from "../../utils/i18n";
import { sessionSecret, sign } from "../auth/session";
import { generateToken } from "../newsletter/tokens";

type Db = ReturnType<typeof getNewsletterDb>;
export type MapEmail = typeof mapEmails.$inferSelect;
export type Answer = NonNullable<MapEmail["answer"]>;
export const ANSWERS: readonly Answer[] = ["tried", "partly", "not_yet"];

const DAY = 24 * 60 * 60 * 1000;
export const REMIND_AFTER_DAYS = 5;
const KEEP_DAYS = 30;
/** A reminder this late no longer makes sense. */
const GIVE_UP_DAYS = 2;
const LIMITS_PER_DAY = { address: 3, sender: 10, total: 300 };

const iso = (ms: number) => new Date(ms).toISOString();

/** Forgets who the reminder was for. */
const cleared = { email: null, topic: null, step: null } as const;

async function emailKey(email: string): Promise<string | null> {
  const secret = sessionSecret();
  return secret && sign(secret, `map-email:${email}`);
}

interface Request {
  email: string;
  ip: string | null;
  lang: Lang;
  topic: string;
  step: string;
  reminder: boolean;
}

export type Reserved =
  | { kind: "ok"; id: string; token: string }
  /** The address refused these emails, bounced or complained. */
  | { kind: "blocked" }
  | { kind: "over_limit" };

/** Counts the email against the limits, and schedules its reminder. */
export async function reserve(db: Db, request: Request): Promise<Reserved> {
  const key = await emailKey(request.email);
  if (!key) throw new Error("SESSION_SECRET is not set");
  const ipKey = request.ip && (await sign(sessionSecret()!, `map-email-ip:${request.ip}`));

  const [blocked] = await db
    .select({ key: mapEmailBlocks.email_key })
    .from(mapEmailBlocks)
    .where(eq(mapEmailBlocks.email_key, key));
  const [suppressed] = await db
    .select({ id: subscribers.id })
    .from(subscribers)
    .where(
      and(
        eq(subscribers.email, request.email),
        inArray(subscribers.status, ["bounced", "complained"]),
      ),
    );
  if (blocked || suppressed) return { kind: "blocked" };

  const id = crypto.randomUUID();
  const token = generateToken();
  const now = Date.now();
  const since = iso(now - DAY);
  const kept = request.reminder ? request : { email: null, topic: null, step: null };

  // One statement, so requests at the same moment cannot all pass the limits.
  const inserted = await db.all<{ id: string }>(sql`
    INSERT INTO map_emails
      (id, token, email, email_key, ip_key, lang, topic, step, reminder, remind_at, created_at, updated_at)
    SELECT ${id}, ${token}, ${kept.email}, ${key}, ${ipKey}, ${request.lang}, ${kept.topic}, ${kept.step},
      ${request.reminder ? "scheduled" : "none"},
      ${request.reminder ? iso(now + REMIND_AFTER_DAYS * DAY) : null}, ${iso(now)}, ${iso(now)}
    WHERE (SELECT count(*) FROM map_emails WHERE created_at > ${since}) < ${LIMITS_PER_DAY.total}
      AND (SELECT count(*) FROM map_emails WHERE created_at > ${since} AND email_key = ${key}) < ${LIMITS_PER_DAY.address}
      AND (SELECT count(*) FROM map_emails WHERE created_at > ${since} AND ip_key = ${ipKey}) < ${LIMITS_PER_DAY.sender}
    RETURNING id`);
  return inserted.length > 0 ? { kind: "ok", id, token } : { kind: "over_limit" };
}

/** Sending the same map again moves its reminder, rather than adding a second one. */
export async function dropEarlierReminders(db: Db, id: string): Promise<void> {
  const [latest] = await db.select().from(mapEmails).where(eq(mapEmails.id, id));
  if (!latest?.email || latest.topic === null) return;
  await db
    .update(mapEmails)
    .set({ ...cleared, reminder: "canceled", updated_at: iso(Date.now()) })
    .where(
      and(
        ne(mapEmails.id, id),
        eq(mapEmails.email, latest.email),
        eq(mapEmails.topic, latest.topic),
        eq(mapEmails.reminder, "scheduled"),
      ),
    );
}

/** The map itself could not be sent, so there is nothing to remind about. */
export async function release(db: Db, id: string): Promise<void> {
  await db.delete(mapEmails).where(eq(mapEmails.id, id));
}

export async function getByToken(db: Db, token: string): Promise<MapEmail | null> {
  const [row] = await db.select().from(mapEmails).where(eq(mapEmails.token, token));
  return row ?? null;
}

export async function cancelReminder(db: Db, token: string): Promise<void> {
  await db
    .update(mapEmails)
    .set({ ...cleared, reminder: "canceled", updated_at: iso(Date.now()) })
    .where(and(eq(mapEmails.token, token), eq(mapEmails.reminder, "scheduled")));
}

async function block(db: Db, key: string): Promise<void> {
  const now = iso(Date.now());
  await db.insert(mapEmailBlocks).values({ email_key: key, created_at: now }).onConflictDoNothing();
  await db
    .update(mapEmails)
    .set({ ...cleared, reminder: "canceled", updated_at: now })
    .where(and(eq(mapEmails.email_key, key), eq(mapEmails.reminder, "scheduled")));
}

/** "Don't send these to me again", from the link in a map email. */
export async function blockByToken(db: Db, token: string): Promise<void> {
  const row = await getByToken(db, token);
  if (row?.email_key) await block(db, row.email_key);
}

/** After a hard bounce or a spam complaint. */
export async function blockAddress(db: Db, email: string): Promise<void> {
  const key = await emailKey(email);
  if (key) await block(db, key);
}

/** Only once the reminder has gone out. The last answer counts. */
export async function saveAnswer(db: Db, token: string, answer: Answer): Promise<boolean> {
  const rows = await db
    .update(mapEmails)
    .set({ answer, updated_at: iso(Date.now()) })
    .where(and(eq(mapEmails.token, token), eq(mapEmails.reminder, "sent")))
    .returning({ id: mapEmails.id });
  return rows.length > 0;
}

/**
 * Takes up to `limit` reminders that are due. A row left in "sending" for 15
 * minutes was interrupted, and is taken again.
 */
export async function claimDueReminders(db: Db, limit: number): Promise<MapEmail[]> {
  const now = Date.now();
  const due = db
    .select({ id: mapEmails.id })
    .from(mapEmails)
    .where(
      or(
        and(eq(mapEmails.reminder, "scheduled"), lte(mapEmails.remind_at, iso(now))),
        and(eq(mapEmails.reminder, "sending"), lt(mapEmails.updated_at, iso(now - 15 * 60 * 1000))),
      ),
    )
    .orderBy(mapEmails.remind_at)
    .limit(limit);
  return db
    .update(mapEmails)
    .set({ reminder: "sending", updated_at: iso(now) })
    .where(inArray(mapEmails.id, due))
    .returning();
}

export async function finishReminder(
  db: Db,
  row: MapEmail,
  outcome: "sent" | "failed" | "retry",
): Promise<void> {
  const now = Date.now();
  const tooLate = Date.parse(row.created_at) + (REMIND_AFTER_DAYS + GIVE_UP_DAYS) * DAY < now;
  const change =
    outcome === "retry" && !tooLate
      ? { reminder: "scheduled" as const, remind_at: iso(now + 10 * 60 * 1000) }
      : { ...cleared, reminder: outcome === "sent" ? ("sent" as const) : ("failed" as const) };
  await db
    .update(mapEmails)
    .set({ ...change, updated_at: iso(now) })
    .where(eq(mapEmails.id, row.id));
}

/** Drops what is no longer needed to tell people or senders apart. */
export async function forgetOld(db: Db): Promise<void> {
  const now = Date.now();
  await db
    .update(mapEmails)
    .set({ ip_key: null })
    .where(and(isNotNull(mapEmails.ip_key), lt(mapEmails.created_at, iso(now - DAY))));
  await db
    .update(mapEmails)
    .set({ ...cleared, token: null, email_key: null })
    .where(and(isNotNull(mapEmails.token), lt(mapEmails.created_at, iso(now - KEEP_DAYS * DAY))));
}
