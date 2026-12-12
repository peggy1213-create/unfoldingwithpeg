import { and, desc, eq, lt, lte, or } from "drizzle-orm";
import { adminEmails } from "../../db/newsletter-schema";
import type { getNewsletterDb } from "../../db";

type Db = ReturnType<typeof getNewsletterDb>;

export type AdminEmailResult = { to: string; ok: boolean; error?: string };

/** One recipient plus the values that fill its `{{Variable}}` placeholders
 * — empty for a plain broadcast (same body to everyone), populated from a
 * Google Sheet row for a personalized send. See lib/admin/personalize.ts. */
export interface AdminRecipient {
  to: string;
  vars: Record<string, string>;
}

export interface NewAdminEmail {
  id: string;
  recipients: AdminRecipient[];
  subject: string;
  body: string;
  /** ISO 8601 UTC. */
  scheduledAt: string;
}

/**
 * Parses the `recipients` JSON column. Accepts both the current shape
 * (`AdminRecipient[]`) and the plain `string[]` every row had before
 * personalization existed, so a row scheduled before this shipped still
 * sends correctly once the tick picks it up.
 */
export function normalizeRecipients(raw: unknown): AdminRecipient[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((entry): AdminRecipient => {
    if (typeof entry === "string") return { to: entry, vars: {} };
    const to = typeof entry?.to === "string" ? entry.to : "";
    const vars =
      entry?.vars && typeof entry.vars === "object" ? (entry.vars as Record<string, string>) : {};
    return { to, vars };
  });
}

export async function createScheduledAdminEmail(
  db: Db,
  input: NewAdminEmail,
): Promise<void> {
  const now = new Date().toISOString();
  await db.insert(adminEmails).values({
    id: input.id,
    recipients: JSON.stringify(input.recipients),
    subject: input.subject,
    body: input.body,
    status: "scheduled",
    scheduled_at: input.scheduledAt,
    created_at: now,
    updated_at: now,
  });
}

/** For the admin page's list — everything, most recently scheduled first. */
export async function listAdminEmails(db: Db, limit = 50) {
  return db
    .select()
    .from(adminEmails)
    .orderBy(desc(adminEmails.scheduled_at))
    .limit(limit);
}

/** A `sending` row older than this is assumed to be from a tick that was
 * killed mid-send (the Workers CPU limit, a deploy), not one still working —
 * there is no per-recipient ledger here to resume from, so the whole row is
 * reclaimed and sent again from scratch. */
const STALE_SENDING_MS = 10 * 60 * 1000;

/**
 * Claim every admin email due to go out, via a conditional UPDATE so two
 * overlapping ticks cannot both take the same row — the same pattern as
 * claimDueCampaigns in lib/newsletter/queries.ts.
 */
export async function claimDueAdminEmails(db: Db, nowIso: string) {
  const staleBefore = new Date(
    Date.parse(nowIso) - STALE_SENDING_MS,
  ).toISOString();

  return db
    .update(adminEmails)
    .set({ status: "sending", updated_at: nowIso })
    .where(
      or(
        and(
          eq(adminEmails.status, "scheduled"),
          lte(adminEmails.scheduled_at, nowIso),
        ),
        and(
          eq(adminEmails.status, "sending"),
          lt(adminEmails.updated_at, staleBefore),
        ),
      ),
    )
    .returning();
}

export async function finishAdminEmail(
  db: Db,
  id: string,
  status: "sent" | "failed",
  results: AdminEmailResult[],
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .update(adminEmails)
    .set({
      status,
      result_json: JSON.stringify(results),
      sent_at: now,
      updated_at: now,
    })
    .where(eq(adminEmails.id, id));
}

/** True if it was actually canceled — false if it had already gone out (or
 * started going out) by the time this ran. */
export async function cancelScheduledAdminEmail(
  db: Db,
  id: string,
): Promise<boolean> {
  const rows = await db
    .update(adminEmails)
    .set({ status: "canceled", updated_at: new Date().toISOString() })
    .where(and(eq(adminEmails.id, id), eq(adminEmails.status, "scheduled")))
    .returning();
  return rows.length > 0;
}
