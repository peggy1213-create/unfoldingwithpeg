import { and, eq, inArray, lte, notExists, sql } from "drizzle-orm";
import { tiersToColumn } from "./schedule";
import {
  campaigns,
  checkupReports,
  deliveries,
  emailEvents,
  subscribers,
} from "../../db/newsletter-schema";
import type { getNewsletterDb } from "../../db";
import type { Lang } from "../../utils/i18n";
import { generateToken } from "./tokens";
import type { LangSource } from "./lang";

type Db = ReturnType<typeof getNewsletterDb>;

/** Statuses that must never be revived by a re-signup or an import. */
const SUPPRESSED = ["bounced", "complained"] as const;

// ---------------------------------------------------------------------------
// Subscribers
// ---------------------------------------------------------------------------

export interface SignupInput {
  email: string;
  lang: Lang;
  lang_source: LangSource;
  source?: string | null;
  ip_hash?: string | null;
  user_agent?: string | null;
}

/** What `startSignup` decided to do. The caller must not reveal this. */
export type SignupOutcome =
  /** New row, or a previous pending row reissued a token. Send the email. */
  | { kind: "needs_confirmation"; confirmToken: string }
  /** Already `active`. Send nothing; say the same thing to the visitor. */
  | { kind: "already_active" }
  /** Hard-bounced or complained before. Send nothing, ever. */
  | { kind: "suppressed" };

/**
 * Begin a double opt-in signup.
 *
 * Idempotent by design: the same address can be submitted repeatedly without
 * creating duplicates or sending a second email to someone already subscribed.
 * The caller must return an identical response for every outcome — the form is
 * public, so distinguishing "new" from "already subscribed" would turn it into
 * an oracle for testing whether an address is on the list.
 *
 * A previously unsubscribed address CAN sign up again: that is a fresh,
 * deliberate act of consent. A bounced or complained address cannot, because
 * re-sending to it is what gets a domain blocked.
 */
export async function startSignup(
  db: Db,
  input: SignupInput,
): Promise<SignupOutcome> {
  const existing = await db
    .select({
      id: subscribers.id,
      status: subscribers.status,
      confirm_token: subscribers.confirm_token,
    })
    .from(subscribers)
    .where(eq(subscribers.email, input.email))
    .then((r) => r[0]);

  const now = new Date().toISOString();

  if (existing) {
    if ((SUPPRESSED as readonly string[]).includes(existing.status)) {
      return { kind: "suppressed" };
    }
    if (existing.status === "active") {
      return { kind: "already_active" };
    }

    // pending or unsubscribed -> (re)issue a confirmation token. A new token
    // invalidates any older link, so a forwarded email cannot confirm later.
    const confirmToken = generateToken();
    await db
      .update(subscribers)
      .set({
        status: "pending",
        lang: input.lang,
        lang_source: input.lang_source,
        source: input.source ?? null,
        confirm_token: confirmToken,
        confirmed_at: null,
        ip_hash: input.ip_hash ?? null,
        user_agent: input.user_agent ?? null,
        updated_at: now,
      })
      .where(eq(subscribers.id, existing.id));
    return { kind: "needs_confirmation", confirmToken };
  }

  const confirmToken = generateToken();
  await db.insert(subscribers).values({
    id: crypto.randomUUID(),
    email: input.email,
    lang: input.lang,
    lang_source: input.lang_source,
    status: "pending",
    source: input.source ?? null,
    confirm_token: confirmToken,
    // Permanent: it goes in the List-Unsubscribe header of every future email.
    unsubscribe_token: generateToken(),
    consent_source: "form",
    consent_at: now,
    // Signups through the form arrive after the warm-up, so they are tier 1.
    warmup_tier: 1,
    ip_hash: input.ip_hash ?? null,
    user_agent: input.user_agent ?? null,
    created_at: now,
    updated_at: now,
  });

  return { kind: "needs_confirmation", confirmToken };
}

/**
 * Complete double opt-in. Returns the subscriber, or null when the token is
 * unknown or already spent.
 *
 * The token is cleared in the same statement that flips the status, and the
 * WHERE clause requires it to still be present — so two clicks on the same
 * link (a mail client prefetch followed by the human) cannot both succeed.
 */
export async function confirmSubscriber(db: Db, token: string) {
  const now = new Date().toISOString();
  const rows = await db
    .update(subscribers)
    .set({
      status: "active",
      confirmed_at: now,
      confirm_token: null,
      updated_at: now,
    })
    .where(
      and(eq(subscribers.confirm_token, token), eq(subscribers.status, "pending")),
    )
    .returning({
      id: subscribers.id,
      email: subscribers.email,
      lang: subscribers.lang,
      unsubscribe_token: subscribers.unsubscribe_token,
    });

  if (rows.length > 0) return rows[0];

  // Already confirmed? Treat a second click as success rather than an error:
  // the subscriber's intent was satisfied, and showing them a failure page
  // after they did the right thing is worse than being idempotent. Only a
  // token that matches nothing at all is a real failure.
  return null;
}

/** Look up a subscriber by their permanent unsubscribe/preferences token. */
export async function getByUnsubscribeToken(db: Db, token: string) {
  return db
    .select()
    .from(subscribers)
    .where(eq(subscribers.unsubscribe_token, token))
    .then((r) => r[0] ?? null);
}

export type UnsubscribeReason =
  | "too_many_emails"
  | "not_relevant"
  | "never_signed_up"
  | "other";

/**
 * Unsubscribe by token. Idempotent: unsubscribing twice succeeds.
 *
 * Must stay cheap and side-effect-free beyond the status change, because it is
 * called by mailbox providers' one-click machinery (RFC 8058) with no human
 * present and no chance to retry. `feedback` is only ever supplied by the
 * confirmation page's own form, so a one-click POST (which carries only a
 * token) leaves both columns untouched.
 */
export async function unsubscribeByToken(
  db: Db,
  token: string,
  feedback?: { reason: UnsubscribeReason | null; note: string | null },
): Promise<boolean> {
  const now = new Date().toISOString();
  const rows = await db
    .update(subscribers)
    .set({
      status: "unsubscribed",
      updated_at: now,
      ...(feedback && {
        unsubscribe_reason: feedback.reason,
        unsubscribe_note: feedback.note,
      }),
    })
    .where(eq(subscribers.unsubscribe_token, token))
    .returning({ id: subscribers.id });
  return rows.length > 0;
}

/** Set the language a subscriber receives, recording that they chose it. */
export async function setLangByToken(
  db: Db,
  token: string,
  lang: Lang,
): Promise<boolean> {
  const rows = await db
    .update(subscribers)
    .set({ lang, lang_source: "user", updated_at: new Date().toISOString() })
    .where(eq(subscribers.unsubscribe_token, token))
    .returning({ id: subscribers.id });
  return rows.length > 0;
}

/** One unsubscribe, as /admin/unsubscribes lists it. */
export interface UnsubscribeFeedbackRow {
  email: string;
  lang: Lang;
  reason: UnsubscribeReason | null;
  note: string | null;
  unsubscribed_at: string;
}

/**
 * Every unsubscribe, newest first, whether or not they left feedback.
 *
 * `updated_at` doubles as the unsubscribe time: nothing else touches an
 * `unsubscribed` row afterward, so the column that is normally "last write"
 * is exactly the moment they left.
 */
export async function getUnsubscribeFeedback(
  db: Db,
  limit: number,
): Promise<UnsubscribeFeedbackRow[]> {
  const rows = await db
    .select({
      email: subscribers.email,
      lang: subscribers.lang,
      reason: subscribers.unsubscribe_reason,
      note: subscribers.unsubscribe_note,
      unsubscribed_at: subscribers.updated_at,
    })
    .from(subscribers)
    .where(eq(subscribers.status, "unsubscribed"))
    .orderBy(sql`${subscribers.updated_at} desc`)
    .limit(limit);
  return rows;
}

/**
 * Force-suppress an address after SES reports a hard bounce or a complaint.
 *
 * Keyed on email rather than id because an SNS notification carries the
 * address, not our row id. Unconditional: a complaint from an active
 * subscriber must suppress them even mid-campaign.
 */
export async function suppressByEmail(
  db: Db,
  email: string,
  status: "bounced" | "complained",
): Promise<void> {
  await db
    .update(subscribers)
    .set({ status, updated_at: new Date().toISOString() })
    .where(eq(subscribers.email, email));
}

// ---------------------------------------------------------------------------
// Campaigns
// ---------------------------------------------------------------------------

/** One campaign as the schedule reconciler sees it. */
export interface CampaignScheduleRow {
  id: string;
  translation_key: string;
  collection: "posts" | "issues";
  status: "draft" | "scheduled" | "sending" | "sent" | "canceled";
  scheduled_at: string | null;
  target_tiers: string | null;
  source: "frontmatter" | "manual";
}

/**
 * Every campaign, as the reconciler needs to see it.
 *
 * Unfiltered on purpose. The table holds one row per issue ever sent, which
 * is a handful a year, so a full scan is cheaper than the three filtered
 * queries it would otherwise take — and the reconciler needs the terminal
 * rows too, precisely so it leaves them alone.
 */
export async function getCampaignSchedules(
  db: Db,
): Promise<CampaignScheduleRow[]> {
  return db
    .select({
      id: campaigns.id,
      translation_key: campaigns.translation_key,
      collection: campaigns.collection,
      status: campaigns.status,
      scheduled_at: campaigns.scheduled_at,
      target_tiers: campaigns.target_tiers,
      source: campaigns.source,
    })
    .from(campaigns);
}

/**
 * Create a campaign from a frontmatter send time.
 *
 * `source` is what marks it as the reconciler's to manage later; a row
 * written by hand defaults to "manual" and is never touched again.
 */
export async function createScheduledCampaign(
  db: Db,
  input: {
    id: string;
    translationKey: string;
    collection: "posts" | "issues";
    scheduledAt: string;
    /** Warm-up tiers to send to; undefined means every tier. */
    tiers?: number[];
  },
): Promise<void> {
  const now = new Date().toISOString();
  await db.insert(campaigns).values({
    id: input.id,
    translation_key: input.translationKey,
    collection: input.collection,
    status: "scheduled",
    scheduled_at: input.scheduledAt,
    target_tiers: tiersToColumn(input.tiers),
    source: "frontmatter",
    created_at: now,
    updated_at: now,
  });
}

/**
 * Move a frontmatter-managed campaign to a new time, or revive a cancelled
 * one.
 *
 * The WHERE clause is the safety: it refuses any row that is already
 * `sending` or `sent`, and any row a human wrote. A campaign that began
 * sending between the reconciler's read and this write is therefore left
 * alone rather than yanked back to `scheduled` mid-send.
 *
 * Returns whether a row actually moved.
 */
export async function rescheduleManagedCampaign(
  db: Db,
  id: string,
  scheduledAt: string,
  tiers?: number[],
): Promise<boolean> {
  const now = new Date().toISOString();
  const rows = await db
    .update(campaigns)
    .set({
      status: "scheduled",
      scheduled_at: scheduledAt,
      // The audience moves with the time: a campaign whose tiers were edited
      // must not keep sending to the old set.
      target_tiers: tiersToColumn(tiers),
      updated_at: now,
    })
    .where(
      and(
        eq(campaigns.id, id),
        eq(campaigns.source, "frontmatter"),
        inArray(campaigns.status, ["draft", "scheduled", "canceled"]),
      ),
    )
    .returning({ id: campaigns.id });
  return rows.length > 0;
}

/**
 * Cancel a frontmatter-managed campaign whose send time was removed.
 *
 * Same guard as above, and it matters more here: once a send has started,
 * removing the frontmatter field must not stop it halfway and leave half the
 * list with an email the other half never gets. Un-sending is not a thing
 * this system offers, so a campaign past `scheduled` is final.
 */
export async function cancelManagedCampaign(
  db: Db,
  id: string,
): Promise<boolean> {
  const rows = await db
    .update(campaigns)
    .set({ status: "canceled", updated_at: new Date().toISOString() })
    .where(
      and(
        eq(campaigns.id, id),
        eq(campaigns.source, "frontmatter"),
        inArray(campaigns.status, ["draft", "scheduled"]),
      ),
    )
    .returning({ id: campaigns.id });
  return rows.length > 0;
}

/**
 * Atomically claim every campaign that is due.
 *
 * The conditional UPDATE is the whole concurrency story: two cron ticks that
 * overlap (or a tick racing a manual send) both run this, and only one sees
 * the row in `scheduled` state, so only one gets it back from RETURNING. No
 * lock table, no advisory lock, no chance of a double send.
 */
export async function claimDueCampaigns(db: Db, nowIso: string) {
  return db
    .update(campaigns)
    .set({ status: "sending", updated_at: nowIso })
    .where(
      and(
        eq(campaigns.status, "scheduled"),
        lte(campaigns.scheduled_at, nowIso),
      ),
    )
    .returning();
}

/** Campaigns currently mid-send, oldest first — the tick's drain list. */
export async function getSendingCampaigns(db: Db) {
  return db
    .select()
    .from(campaigns)
    .where(eq(campaigns.status, "sending"))
    .orderBy(campaigns.scheduled_at);
}

export async function getCampaignById(db: Db, id: string) {
  return db
    .select()
    .from(campaigns)
    .where(eq(campaigns.id, id))
    .then((r) => r[0] ?? null);
}

/** Put a claimed campaign back, so a later tick retries it unchanged. */
export async function releaseCampaign(db: Db, id: string): Promise<void> {
  await db
    .update(campaigns)
    .set({ status: "scheduled", updated_at: new Date().toISOString() })
    .where(and(eq(campaigns.id, id), eq(campaigns.status, "sending")));
}

export async function markCampaignSent(
  db: Db,
  id: string,
  stats: Record<string, unknown>,
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .update(campaigns)
    .set({
      status: "sent",
      sent_at: now,
      stats_json: JSON.stringify(stats),
      updated_at: now,
    })
    .where(eq(campaigns.id, id));
}

// ---------------------------------------------------------------------------
// Deliveries
// ---------------------------------------------------------------------------

/** Warm-up tiers a campaign targets. NULL / unparseable means all of them. */
export function parseTargetTiers(raw: string | null): number[] | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const tiers = parsed.filter(
      (n): n is number => typeof n === "number" && Number.isInteger(n),
    );
    return tiers.length > 0 ? tiers : null;
  } catch {
    return null;
  }
}

/** The WHERE fragment for "active subscribers in this language and tiers". */
function audienceFilter(lang: Lang, tiers: number[] | null) {
  const tierFilter =
    tiers && tiers.length > 0
      ? sql` AND s.warmup_tier IN (${sql.join(
          tiers.map((t) => sql`${t}`),
          sql`, `,
        )})`
      : sql``;
  return sql`s.status = 'active' AND s.lang = ${lang}${tierFilter}`;
}

/**
 * Create the delivery rows for one language of a campaign.
 *
 * Returns how many rows were newly created, when the driver reports it (D1
 * does). `ON CONFLICT DO NOTHING` against the (campaign_id, subscriber_id)
 * unique index makes this safe to call twice: a tick that dies after
 * enqueueing and before marking progress simply re-runs and adds nothing.
 *
 * One INSERT ... SELECT, so the database picks the audience itself. The number
 * of bound parameters is fixed (campaign, timestamp, language, at most a few
 * tiers) however many subscribers there are. The earlier version selected the
 * audience into the Worker and inserted it back in chunks of 50 rows, which is
 * 300 parameters per statement against D1's limit of 100: it worked for the
 * handful of subscribers every earlier campaign had, and failed outright on
 * the first campaign that had 85 in one language.
 */
export async function enqueueDeliveries(
  db: Db,
  campaignId: string,
  lang: Lang,
  tiers: number[] | null,
): Promise<number> {
  const now = new Date().toISOString();
  const result = await db.run(sql`
    INSERT INTO deliveries (id, campaign_id, subscriber_id, lang, status, created_at)
    SELECT lower(hex(randomblob(16))), ${campaignId}, s.id, s.lang, 'queued', ${now}
    FROM subscribers s
    WHERE ${audienceFilter(lang, tiers)}
    ON CONFLICT DO NOTHING
  `);
  const changes = (result as { meta?: { changes?: number } } | undefined)?.meta
    ?.changes;
  return typeof changes === "number" ? changes : 0;
}

/**
 * How many subscribers who should receive this campaign in `lang` have no
 * delivery row yet. Zero means the audience is fully enqueued.
 *
 * The sender uses this before calling a campaign finished. "Nothing is queued"
 * is not the same as "everyone was sent to": if enqueueing failed, nothing is
 * queued either, and that is exactly how a campaign once ended as sent with
 * 85 of its 87 subscribers never mailed.
 */
export async function countUnenqueued(
  db: Db,
  campaignId: string,
  lang: Lang,
  tiers: number[] | null,
): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)` })
    .from(subscribers)
    .where(
      and(
        eq(subscribers.status, "active"),
        eq(subscribers.lang, lang),
        tiers && tiers.length > 0
          ? inArray(subscribers.warmup_tier, tiers)
          : undefined,
        notExists(
          db
            .select({ one: sql`1` })
            .from(deliveries)
            .where(
              and(
                eq(deliveries.campaign_id, campaignId),
                eq(deliveries.subscriber_id, subscribers.id),
              ),
            ),
        ),
      ),
    );
  return Number(row?.n ?? 0);
}

/**
 * The next batch to send: queued deliveries joined to the address they go to.
 *
 * `limit` is deliberately small — on the Workers free plan each invocation has
 * 10 ms of CPU and 50 external subrequests, and every send is one subrequest.
 * See NEWSLETTER_BATCH_SIZE in src/lib/newsletter/tick.ts.
 */
export async function getQueuedBatch(db: Db, campaignId: string, limit: number) {
  return db
    .select({
      delivery_id: deliveries.id,
      lang: deliveries.lang,
      email: subscribers.email,
      unsubscribe_token: subscribers.unsubscribe_token,
    })
    .from(deliveries)
    .innerJoin(subscribers, eq(deliveries.subscriber_id, subscribers.id))
    .where(
      and(
        eq(deliveries.campaign_id, campaignId),
        eq(deliveries.status, "queued"),
        // A subscriber who unsubscribed or bounced after the campaign was
        // enqueued must not be sent to. Checked here rather than only at
        // enqueue time because a long send can span an unsubscribe.
        eq(subscribers.status, "active"),
      ),
    )
    .limit(limit);
}

/** Queued rows whose subscriber is no longer active — skip without sending. */
export async function cancelStaleQueued(
  db: Db,
  campaignId: string,
): Promise<number> {
  // One UPDATE with a subquery rather than selecting the ids and binding them
  // back: a list of ids is one bound parameter each, and D1 allows 100.
  const stale = await db
    .update(deliveries)
    .set({ status: "failed", error: "subscriber no longer active" })
    .where(
      and(
        eq(deliveries.campaign_id, campaignId),
        eq(deliveries.status, "queued"),
        inArray(
          deliveries.subscriber_id,
          db
            .select({ id: subscribers.id })
            .from(subscribers)
            .where(sql`${subscribers.status} <> 'active'`),
        ),
      ),
    )
    .returning({ id: deliveries.id });
  return stale.length;
}

export async function markDeliverySent(
  db: Db,
  id: string,
  sesMessageId: string,
): Promise<void> {
  await db
    .update(deliveries)
    .set({
      status: "sent",
      ses_message_id: sesMessageId,
      sent_at: new Date().toISOString(),
    })
    .where(eq(deliveries.id, id));
}

export async function markDeliveryFailed(
  db: Db,
  id: string,
  error: string,
): Promise<void> {
  await db
    .update(deliveries)
    .set({ status: "failed", error: error.slice(0, 500) })
    .where(eq(deliveries.id, id));
}

/** How many deliveries remain queued for a campaign. */
export async function countQueued(db: Db, campaignId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(deliveries)
    .where(
      and(eq(deliveries.campaign_id, campaignId), eq(deliveries.status, "queued")),
    );
  return row?.count ?? 0;
}

/** Per-status, per-language counts for a finished campaign. */
export async function getCampaignStats(db: Db, campaignId: string) {
  const rows = await db
    .select({
      lang: deliveries.lang,
      status: deliveries.status,
      count: sql<number>`count(*)`,
    })
    .from(deliveries)
    .where(eq(deliveries.campaign_id, campaignId))
    .groupBy(deliveries.lang, deliveries.status);

  const stats: Record<string, number> = {};
  for (const r of rows) stats[`${r.lang}:${r.status}`] = r.count;
  return stats;
}

// ---------------------------------------------------------------------------
// Email events (SES -> SNS webhook)
// ---------------------------------------------------------------------------

export async function recordEmailEvent(
  db: Db,
  type: typeof emailEvents.$inferInsert.type,
  sesMessageId: string | null,
  payload: unknown,
): Promise<void> {
  await db.insert(emailEvents).values({
    id: crypto.randomUUID(),
    ses_message_id: sesMessageId,
    type,
    payload_json: JSON.stringify(payload),
    created_at: new Date().toISOString(),
  });
}

/** Mark the delivery a bounce/complaint refers to, if we have its row. */
export async function markDeliveryFeedback(
  db: Db,
  sesMessageId: string,
  status: "bounced" | "complained",
): Promise<void> {
  await db
    .update(deliveries)
    .set({ status })
    .where(eq(deliveries.ses_message_id, sesMessageId));
}

/**
 * Record the first open or click SES reports for a delivery.
 *
 * `COALESCE` keeps only the first timestamp: engagement tracking fires
 * repeatedly (every forwarded read, every link clicked), and a dashboard
 * asking "did they ever open this" wants the one moment that answered that,
 * not the latest. Unconditional on `ses_message_id` matching nothing, same as
 * `markDeliveryFeedback` — a notification for a delivery row this database
 * never saw (or already pruned) just updates zero rows.
 */
export async function markDeliveryEngagement(
  db: Db,
  sesMessageId: string,
  kind: "open" | "click",
  atIso: string,
): Promise<void> {
  const column = kind === "open" ? deliveries.opened_at : deliveries.clicked_at;
  await db
    .update(deliveries)
    .set({ [kind === "open" ? "opened_at" : "clicked_at"]: sql`COALESCE(${column}, ${atIso})` })
    .where(eq(deliveries.ses_message_id, sesMessageId));
}

/**
 * Live open/click/bounce/complaint counts for a campaign, by language.
 *
 * Unlike `campaigns.stats_json` — a snapshot written once, when the send
 * finishes — this reads `deliveries` fresh every call, because engagement
 * events keep arriving for days after a campaign is done.
 */
export async function getCampaignEngagement(db: Db, campaignId: string) {
  // "Sent" here means SES accepted and attempted the message — `sent`,
  // `bounced` and `complained` all started that way; only the two feedback
  // states moved `status` off `sent` afterward. `queued` and `failed` rows
  // never reached SES and have no ses_message_id, so they can't carry
  // engagement events anyway.
  const rows = await db
    .select({
      lang: deliveries.lang,
      sent: sql<number>`sum(case when ${deliveries.status} in ('sent', 'bounced', 'complained') then 1 else 0 end)`,
      opened: sql<number>`sum(case when ${deliveries.opened_at} is not null then 1 else 0 end)`,
      clicked: sql<number>`sum(case when ${deliveries.clicked_at} is not null then 1 else 0 end)`,
      bounced: sql<number>`sum(case when ${deliveries.status} = 'bounced' then 1 else 0 end)`,
      complained: sql<number>`sum(case when ${deliveries.status} = 'complained' then 1 else 0 end)`,
    })
    .from(deliveries)
    .where(eq(deliveries.campaign_id, campaignId))
    .groupBy(deliveries.lang);

  return rows;
}

/** Subscribers still awaiting confirmation, for a pending-signup cleanup. */
export async function getStalePending(db: Db, olderThanIso: string) {
  return db
    .select({ id: subscribers.id, email: subscribers.email })
    .from(subscribers)
    .where(
      and(
        eq(subscribers.status, "pending"),
        lte(subscribers.created_at, olderThanIso),
        // Imported rows parked as pending have no token and are not stale
        // signups — leave them for the re-permission campaign.
        sql`${subscribers.confirm_token} IS NOT NULL`,
      ),
    );
}

// ---------------------------------------------------------------------------
// Checkup reports
// ---------------------------------------------------------------------------

export interface SaveCheckupReportInput {
  email: string;
  lang: Lang;
  courseName: string | null;
  stakes: "routine" | "high";
  q1: number;
  q2: number;
  q3: number;
  q4: number;
}

/** How many reports one address can be sent in any 24 hours. */
export const MAX_CHECKUP_REPORTS_PER_DAY = 3;

/**
 * Persist one Learning Transfer Check submission and return its access
 * token, or null when this address has reached the daily limit. Each saved row
 * sends one email, so on top of the endpoint's bot check this limit stops it
 * being used to flood one inbox.
 *
 * The count and the insert are one statement, so a burst of simultaneous
 * requests cannot all pass the check before any of them has written.
 *
 * Otherwise always a fresh row — unlike `startSignup`, there is no identity to
 * upsert against: the same person retaking the quiz with a different answer
 * gets a new, independent report rather than overwriting the last one.
 */
export async function saveCheckupReport(
  db: Db,
  input: SaveCheckupReportInput,
): Promise<string | null> {
  const token = generateToken();
  const now = new Date();
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const result = await db.run(sql`
    INSERT INTO ${checkupReports}
      (id, token, email, lang, course_name, stakes, q1, q2, q3, q4, created_at)
    SELECT ${crypto.randomUUID()}, ${token}, ${input.email}, ${input.lang},
      ${input.courseName}, ${input.stakes}, ${input.q1}, ${input.q2},
      ${input.q3}, ${input.q4}, ${now.toISOString()}
    WHERE (
      SELECT COUNT(*) FROM ${checkupReports}
      WHERE email = ${input.email} AND created_at > ${dayAgo}
    ) < ${MAX_CHECKUP_REPORTS_PER_DAY}
  `);
  return result.meta.changes > 0 ? token : null;
}

/** Look up a saved report by its bearer token, for the report page. */
export async function getCheckupReportByToken(db: Db, token: string) {
  return db
    .select()
    .from(checkupReports)
    .where(eq(checkupReports.token, token))
    .then((r) => r[0] ?? null);
}

// ---------------------------------------------------------------------------
// Admin-scheduled campaigns (source = "manual")
// ---------------------------------------------------------------------------
//
// Written by /admin/newsletter. Every row here is `source: "manual"`, which is
// what keeps the frontmatter reconciler off it (see planScheduleReconcile).
// The same guard logic as the managed variants above applies: the UPDATE's
// WHERE clause re-checks status, so a campaign the tick claimed between the
// page load and the click is never yanked back.

/** Deterministic id, so a second "schedule" for one issue collides instead of double-sending. */
export function manualCampaignId(
  collection: "posts" | "issues",
  translationKey: string,
): string {
  return `manual:${collection}:${translationKey}`;
}

/** Every campaign row for one issue, any source, any status. */
export async function getCampaignsForKey(
  db: Db,
  collection: "posts" | "issues",
  translationKey: string,
) {
  return db
    .select()
    .from(campaigns)
    .where(
      and(
        eq(campaigns.collection, collection),
        eq(campaigns.translation_key, translationKey),
      ),
    );
}

/** Insert a manual campaign. Throws on an id collision (caller revives instead). */
export async function createManualCampaign(
  db: Db,
  input: {
    collection: "posts" | "issues";
    translationKey: string;
    scheduledAt: string;
    tiers?: number[];
  },
): Promise<string> {
  const id = manualCampaignId(input.collection, input.translationKey);
  const now = new Date().toISOString();
  await db.insert(campaigns).values({
    id,
    translation_key: input.translationKey,
    collection: input.collection,
    status: "scheduled",
    scheduled_at: input.scheduledAt,
    target_tiers: tiersToColumn(input.tiers),
    source: "manual",
    created_at: now,
    updated_at: now,
  });
  return id;
}

/** Move (or revive) a manual campaign that has not started sending. */
export async function rescheduleManualCampaign(
  db: Db,
  id: string,
  scheduledAt: string,
  tiers?: number[],
): Promise<boolean> {
  const rows = await db
    .update(campaigns)
    .set({
      status: "scheduled",
      scheduled_at: scheduledAt,
      target_tiers: tiersToColumn(tiers),
      updated_at: new Date().toISOString(),
    })
    .where(
      and(
        eq(campaigns.id, id),
        eq(campaigns.source, "manual"),
        inArray(campaigns.status, ["draft", "scheduled", "canceled"]),
      ),
    )
    .returning({ id: campaigns.id });
  return rows.length > 0;
}

/** Cancel a manual campaign that has not started sending. */
export async function cancelManualCampaign(db: Db, id: string): Promise<boolean> {
  const rows = await db
    .update(campaigns)
    .set({ status: "canceled", updated_at: new Date().toISOString() })
    .where(
      and(
        eq(campaigns.id, id),
        eq(campaigns.source, "manual"),
        inArray(campaigns.status, ["draft", "scheduled"]),
      ),
    )
    .returning({ id: campaigns.id });
  return rows.length > 0;
}

/**
 * Active subscribers per (language, tier) — the audience a send would reach.
 * Same eligibility as enqueueDeliveries: status "active" only.
 */
export async function countActiveAudience(
  db: Db,
): Promise<{ lang: Lang; tier: number; count: number }[]> {
  const rows = await db
    .select({
      lang: subscribers.lang,
      tier: subscribers.warmup_tier,
      count: sql<number>`count(*)`,
    })
    .from(subscribers)
    .where(eq(subscribers.status, "active"))
    .groupBy(subscribers.lang, subscribers.warmup_tier);
  return rows.map((r) => ({ lang: r.lang, tier: r.tier, count: Number(r.count) }));
}
