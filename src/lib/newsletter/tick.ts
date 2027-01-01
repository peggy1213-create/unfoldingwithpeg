import { getNewsletterDb } from "../../db";
import {
  cancelManagedCampaign,
  countUnenqueued,
  cancelStaleQueued,
  claimDueCampaigns,
  countQueued,
  createScheduledCampaign,
  enqueueDeliveries,
  getCampaignSchedules,
  getCampaignStats,
  getQueuedBatch,
  getSendingCampaigns,
  markCampaignSent,
  markDeliveryFailed,
  markDeliverySent,
  parseTargetTiers,
  releaseCampaign,
  rescheduleManagedCampaign,
} from "./queries";
import { mailerFromEnv, type Mailer } from "./ses";
import { personalize } from "./templates";
import { ORIGIN, unsubscribeUrl } from "./strings";
import {
  SCHEDULE_PATH,
  parseScheduleManifest,
  planScheduleReconcile,
} from "./schedule";
import type { Lang } from "../../utils/i18n";
import type { campaigns } from "../../db/newsletter-schema";

type Campaign = typeof campaigns.$inferSelect;

/**
 * How many emails one cron invocation sends.
 *
 * Sized for the Workers FREE plan, which allows 10 ms of CPU and 50 external
 * subrequests per invocation. Each send is one subrequest, and fetching the
 * prebuilt body goes through the ASSETS binding (an internal subrequest, which
 * does not count against the 50).
 *
 * 15 is a deliberately conservative starting point: `observability` is enabled
 * in wrangler.jsonc, so raise it against measured CPU per tick rather than by
 * guessing. At 15/minute a tick clears 900 emails an hour, which is ample for
 * a weekly issue. The cap below is what the subrequest limit allows with room
 * for the D1 calls and the liveness probe.
 *
 * On the paid plan (30 s CPU, 10,000 subrequests) this can go to several
 * hundred and the whole send collapses into one or two ticks.
 */
export const NEWSLETTER_BATCH_SIZE = 15;
const MAX_BATCH_FREE_PLAN = 40;

/** What one reconcile pass did. */
export interface ReconcileResult {
  created: number;
  moved: number;
  canceled: number;
  /** Entries ignored: stale date, or a key a human already owns. */
  skipped: number;
}

/** Languages a campaign is sent in, in a fixed order for reproducibility. */
const LANGS: Lang[] = ["zh-TW", "en"];

/**
 * One prebuilt issue body, generated at build time.
 *
 * See src/pages/newsletter/email/[...slug].json.ts. Rendering Markdown per
 * recipient inside a 10 ms CPU budget is not possible, so the body — including
 * inlined styles — is rendered once per language at build time and fetched
 * here. The only per-recipient work left is a string replace for the footer,
 * which carries the subscriber's unsubscribe token.
 */
interface EmailBody {
  subject: string;
  html: string;
  text: string;
  /**
   * Root-relative path of the issue's own page, for the liveness probe. Null
   * for an email-only issue, which has no page: there is nothing to probe and
   * nothing in the email links to one.
   */
  path: string | null;
}

export interface TickResult {
  /** What reconciling the frontmatter schedule changed, if it ran. */
  reconciled: ReconcileResult | null;
  claimed: number;
  sent: number;
  failed: number;
  skipped: number;
  /** Campaigns deferred because their page was not live yet. */
  deferred: number;
}

/**
 * One pass of the newsletter sender, called from the Worker's `scheduled`
 * handler every minute.
 *
 * Shape of a pass:
 *   0. Reconcile `campaigns` against the build-time schedule manifest, so an
 *      issue's `newsletterSendAt` is the only place a send time is written.
 *   1. Claim any campaign whose `scheduled_at` has passed, with a conditional
 *      UPDATE so two overlapping ticks cannot both take it.
 *   2. For each campaign now `sending`, check its page is actually live, then
 *      materialise delivery rows and drain a bounded batch.
 *   3. Mark the campaign `sent` once nothing is queued.
 *
 * Every step is idempotent, because a tick can be killed at any point by the
 * CPU limit and the next one has to pick up cleanly.
 */
export async function runNewsletterTick(
  env: Record<string, unknown>,
  batchSize = NEWSLETTER_BATCH_SIZE,
): Promise<TickResult> {
  const result: TickResult = {
    reconciled: null,
    claimed: 0,
    sent: 0,
    failed: 0,
    skipped: 0,
    deferred: 0,
  };
  const db = getNewsletterDb();
  const now = new Date().toISOString();

  // --- 0. Reconcile --------------------------------------------------------
  // Deliberately ahead of the claim: an issue whose manifest time has just
  // passed is then created and sent on the same tick, rather than waiting a
  // minute for the next one.
  try {
    result.reconciled = await reconcileSchedule(env, db, now);
  } catch (err) {
    // Never fatal. Reconciling is how new campaigns appear, but a failure
    // here must not stop a campaign that is already mid-send.
    console.error("[newsletter] reconcile failed", err);
  }

  // --- 1. Claim ------------------------------------------------------------
  try {
    const claimed = await claimDueCampaigns(db, now);
    result.claimed = claimed.length;
  } catch (err) {
    console.error("[newsletter] claim failed", err);
    return result;
  }

  // --- 2. Drain ------------------------------------------------------------
  const sending = await getSendingCampaigns(db);
  if (sending.length === 0) return result;

  const mailer = mailerFromEnv(env);
  const limit = Math.min(batchSize, MAX_BATCH_FREE_PLAN);

  // One campaign per tick. Draining several would split the subrequest budget
  // and make a tick's cost unpredictable; a queued campaign simply waits a
  // minute, which is immaterial for a weekly newsletter.
  const campaign = sending[0];

  const bodies = await loadBodies(env, campaign);
  if (!bodies) {
    // The issue's page is not live yet. The public routes are prerendered and
    // built by GitHub Actions on its own schedule (01:17 / 05:17 / 13:17 UTC),
    // so a campaign scheduled too close to a build — or a build that ran late
    // — would otherwise email everyone a link to a 404. Put the campaign back
    // and let a later tick retry: the send slides, nothing breaks.
    await releaseCampaign(db, campaign.id);
    result.deferred = 1;
    console.warn(
      `[newsletter] deferring campaign ${campaign.id}: issue page not live yet`,
    );
    return result;
  }

  // Materialise the ledger. Safe to repeat: the unique index on
  // (campaign_id, subscriber_id) makes a second enqueue a no-op.
  const tiers = parseTargetTiers(campaign.target_tiers);
  let enqueueFailed = false;
  for (const lang of LANGS) {
    if (!bodies[lang]) continue; // no translation published — skip, never fall back
    try {
      await enqueueDeliveries(db, campaign.id, lang, tiers);
    } catch (err) {
      console.error(`[newsletter] enqueue failed (${lang})`, err);
      enqueueFailed = true;
    }
  }

  // A failed enqueue must stop the campaign, not be stepped over. Carrying on
  // sends to whoever did get a row and then finds nothing queued, which reads
  // as "finished": that is how a whole language once went unmailed while the
  // campaign was marked sent. Put it back so the next tick tries again.
  if (enqueueFailed) {
    await releaseCampaign(db, campaign.id);
    result.deferred = 1;
    return result;
  }

  // Drop anyone who unsubscribed, bounced or complained since enqueue.
  result.skipped += await cancelStaleQueued(db, campaign.id);

  // --- 3. Send -------------------------------------------------------------
  const batch = await getQueuedBatch(db, campaign.id, limit);

  for (const row of batch) {
    const body = bodies[row.lang];
    if (!body) {
      await markDeliveryFailed(db, row.delivery_id, `no body for ${row.lang}`);
      result.failed++;
      continue;
    }

    const personalized = personalize(body, row.lang, row.unsubscribe_token);

    const send = await mailer.send({
      to: row.email,
      subject: body.subject,
      html: personalized.html,
      text: personalized.text,
      unsubscribeUrl: unsubscribeUrl(row.unsubscribe_token),
    });

    if (send.ok) {
      await markDeliverySent(db, row.delivery_id, send.messageId ?? "");
      result.sent++;
    } else if (send.retryable) {
      // Left `queued` on purpose: throttling and 5xx deserve another tick, and
      // leaving the row untouched is what makes that automatic.
      console.warn(`[newsletter] retryable send failure: ${send.error}`);
      break; // stop the batch — if SES is throttling, the rest will fail too
    } else {
      await markDeliveryFailed(db, row.delivery_id, send.error ?? "unknown");
      result.failed++;
    }
  }

  // --- 4. Finish -----------------------------------------------------------
  const remaining = await countQueued(db, campaign.id);
  if (remaining === 0) {
    // Nothing queued only means done if everyone who should be on the list is
    // on it. If anyone is missing, stay in `sending`: the next tick enqueues
    // them again.
    let unenqueued = 0;
    for (const lang of LANGS) {
      if (!bodies[lang]) continue;
      unenqueued += await countUnenqueued(db, campaign.id, lang, tiers);
    }
    if (unenqueued > 0) {
      console.error(
        `[newsletter] campaign ${campaign.id} not finished: ${unenqueued} ` +
          `subscriber(s) have no delivery row`,
      );
      return result;
    }

    const stats = await getCampaignStats(db, campaign.id);
    await markCampaignSent(db, campaign.id, stats);
    console.log(
      `[newsletter] campaign ${campaign.id} complete: ${JSON.stringify(stats)}`,
    );
  }

  return result;
}

/**
 * Fetch the prebuilt email bodies for a campaign, and confirm the issue's page
 * is live.
 *
 * Returns null when the page is not yet reachable, which is the signal to
 * defer the whole campaign. Both the body asset and the page come from the
 * same build, so a 200 on the body is strong evidence the page exists — but
 * the page is probed too, because the page URL is what goes in the email and
 * it is the thing a subscriber will click.
 */
async function loadBodies(
  env: Record<string, unknown>,
  campaign: Campaign,
): Promise<Partial<Record<Lang, EmailBody>> | null> {
  const assets = env.ASSETS as { fetch: typeof fetch } | undefined;
  const bodies: Partial<Record<Lang, EmailBody>> = {};

  for (const lang of LANGS) {
    const assetPath = `/newsletter/email/${campaign.translation_key}.${lang}.json`;
    const url = `${ORIGIN}${assetPath}`;

    try {
      // Through the ASSETS binding where available: an internal subrequest, so
      // it does not consume the free plan's 50 external subrequests.
      const res = assets
        ? await assets.fetch(new Request(url))
        : await fetch(url);
      if (!res.ok) continue;
      const body = (await res.json()) as EmailBody;
      if (body?.html && body?.text && body?.subject) bodies[lang] = body;
    } catch (err) {
      console.warn(`[newsletter] body fetch failed (${lang})`, err);
    }
  }

  // No language has a body: the build has not published this issue yet.
  if (Object.keys(bodies).length === 0) return null;

  // Probe the page a subscriber will actually land on. A HEAD is enough and
  // costs one subrequest.
  for (const body of Object.values(bodies)) {
    if (!body?.path) continue;
    try {
      const res = await fetch(`${ORIGIN}${body.path}`, { method: "HEAD" });
      if (!res.ok) return null;
    } catch {
      // A network failure here is not proof the page is missing, but sending
      // on an unverified page is the worse risk — defer and retry.
      return null;
    }
  }

  return bodies;
}

// ---------------------------------------------------------------------------
// Schedule reconciliation
// ---------------------------------------------------------------------------

/**
 * Bring `campaigns` into line with what the published content says.
 *
 * The content files decide whether and when an issue is emailed; this is the
 * only thing that writes that decision into the database. It is a reconciler
 * rather than a handler fired at publish time, which is what makes it safe to
 * run every minute: it reads the whole desired state and makes the table
 * match, so a missed build, a Worker restart or a replayed deploy all
 * converge on the same place. There is no event to lose.
 *
 * What it will and will not change is decided in planScheduleReconcile()
 * (src/lib/newsletter/schedule.ts); this function only fetches, applies and
 * logs.
 *
 * Returns null when it declined to act at all. A manifest it cannot fetch or
 * parse means a broken or old build — never "the content now asks for
 * nothing" — and cancelling the week's send over an asset that 404'd would be
 * the worst available reading of an ambiguous signal.
 */
export async function reconcileSchedule(
  env: Record<string, unknown>,
  db: ReturnType<typeof getNewsletterDb>,
  nowIso: string,
): Promise<ReconcileResult | null> {
  const manifest = await loadSchedule(env);
  if (!manifest) return null;

  const existing = await getCampaignSchedules(db);
  const { actions, skipped } = planScheduleReconcile(
    manifest,
    existing,
    Date.parse(nowIso),
  );

  for (const reason of skipped) {
    console.warn(`[newsletter] reconcile skipped ${reason}`);
  }

  const result: ReconcileResult = {
    created: 0,
    moved: 0,
    canceled: 0,
    skipped: skipped.length,
  };

  for (const action of actions) {
    try {
      if (action.kind === "create") {
        await createScheduledCampaign(db, {
          id: action.id,
          translationKey: action.translationKey,
          collection: action.collection,
          scheduledAt: action.scheduledAt,
          tiers: action.tiers,
        });
        result.created++;
        console.log(
          `[newsletter] reconcile: scheduled ${action.id} for ${action.scheduledAt}`,
        );
      } else if (action.kind === "move") {
        // The UPDATE re-checks status and source, so a campaign that began
        // sending between the read above and this write is left alone rather
        // than yanked back to `scheduled` mid-send.
        if (
          await rescheduleManagedCampaign(
            db,
            action.id,
            action.scheduledAt,
            action.tiers,
          )
        ) {
          result.moved++;
          console.log(
            `[newsletter] reconcile: moved ${action.id} to ${action.scheduledAt} ` +
              `(was ${action.from ?? "-"})`,
          );
        }
      } else if (await cancelManagedCampaign(db, action.id)) {
        result.canceled++;
        console.log(
          `[newsletter] reconcile: canceled ${action.id} — its ` +
            `newsletterSendAt is gone from the published content`,
        );
      }
    } catch (err) {
      // One failed action must not abandon the rest: a unique-constraint
      // collision on a create is self-healing (the row is already there),
      // and the next tick retries anything else.
      console.error(`[newsletter] reconcile action failed`, action.kind, err);
    }
  }

  return result;
}

/**
 * Fetch the build-time manifest, or null if it cannot be trusted.
 *
 * Through the ASSETS binding where available: an internal subrequest, so
 * reading this every minute costs nothing against the free plan's 50 external
 * ones.
 */
async function loadSchedule(env: Record<string, unknown>) {
  const assets = env.ASSETS as { fetch: typeof fetch } | undefined;
  const url = `${ORIGIN}${SCHEDULE_PATH}`;

  try {
    const res = assets ? await assets.fetch(new Request(url)) : await fetch(url);
    if (!res.ok) {
      // A 404 is the normal state on a build that predates this feature, and
      // mid-deploy.
      console.warn(`[newsletter] schedule manifest unavailable (${res.status})`);
      return null;
    }
    const parsed = parseScheduleManifest(await res.json());
    if (!parsed) {
      console.warn("[newsletter] schedule manifest malformed — ignoring it");
    }
    return parsed;
  } catch (err) {
    console.warn("[newsletter] schedule manifest fetch failed", err);
    return null;
  }
}
