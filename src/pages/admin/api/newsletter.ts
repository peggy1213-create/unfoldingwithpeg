import type { APIRoute } from "astro";
import { getNewsletterDb } from "../../../db";
import { campaigns } from "../../../db/newsletter-schema";
import {
  cancelManualCampaign,
  countActiveAudience,
  createManualCampaign,
  getCampaignsForKey,
  manualCampaignId,
  parseTargetTiers,
  rescheduleManualCampaign,
} from "../../../lib/newsletter/queries";
import { validateScheduleInput } from "../../../lib/admin/newsletter-schedule";
import {
  emailCopyKey,
  getEmailCopies,
  getNewsletterEntries,
  type NewsletterEntry,
} from "../../../utils/newsletter";
import type { Lang } from "../../../utils/i18n";

// Reads and writes D1 — must run server-side.
export const prerender = false;

/**
 * Authorization is NOT checked here, same as the other /admin/api routes:
 * this lives under /admin, gated at the edge by Cloudflare Access and,
 * independently, by the password check in src/middleware.ts.
 */

type Campaign = typeof campaigns.$inferSelect;

/**
 * Every published issue, with whatever campaign state it has.
 *
 * Issues come from the same content the build turns into email bodies, so
 * anything listed here has a body and (unless email-only) a live page — the
 * race between the GitHub Actions build and the Worker cron that a hand-written
 * row has to time around does not exist for it.
 */
export const GET: APIRoute = async () => {
  const db = getNewsletterDb();

  const byKey = new Map<
    string,
    {
      collection: "posts" | "issues";
      translationKey: string;
      emailOnly: boolean;
      frontmatterSendAt: string | null;
      frontmatterTiers: number[] | null;
      publishedAt: string;
      langs: Partial<Record<Lang, { title: string; subject: string; href: string }>>;
    }
  >();

  for (const lang of ["zh-TW", "en"] as Lang[]) {
    for (const e of await getNewsletterEntries(lang, { includeScheduled: true })) {
      const id = `${e.collection}:${e.translationKey}`;
      let row = byKey.get(id);
      if (!row) {
        row = {
          collection: e.collection,
          translationKey: e.translationKey,
          emailOnly: e.emailOnly,
          frontmatterSendAt: e.sendAt ? e.sendAt.toISOString() : null,
          frontmatterTiers: e.tiers ?? null,
          publishedAt: e.publishedAt.toISOString(),
          langs: {},
        };
        byKey.set(id, row);
      }
      if (e.sendAt && !row.frontmatterSendAt) {
        row.frontmatterSendAt = e.sendAt.toISOString();
      }
      row.langs[lang] = { title: e.title, subject: e.subject, href: e.href };
    }
  }

  const copies = await getEmailCopies();
  const allCampaigns = await db.select().from(campaigns);
  const audience = await countActiveAudience(db);

  const issues = [...byKey.values()]
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
    .map((row) => {
      const mine = allCampaigns.filter(
        (c) => c.collection === row.collection && c.translation_key === row.translationKey,
      );
      const current = pickCurrent(mine);
      return {
        ...row,
        // Languages whose email uses an email copy instead of the post's wording.
        emailCopy: (["zh-TW", "en"] as Lang[]).filter((l) =>
          copies.has(emailCopyKey(row.collection, row.translationKey, l)),
        ),
        campaign: current
          ? {
              id: current.id,
              source: current.source,
              status: current.status,
              scheduled_at: current.scheduled_at,
              sent_at: current.sent_at,
              tiers: parseTargetTiers(current.target_tiers),
            }
          : null,
        ...schedulability(row.frontmatterSendAt, mine),
      };
    });

  return json(200, { issues, audience });
};

export const POST: APIRoute = async ({ request }) => {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json(400, { ok: false, error: "Invalid request body." });
  }

  const collection = body.collection;
  const translationKey = typeof body.translationKey === "string" ? body.translationKey : "";
  if ((collection !== "posts" && collection !== "issues") || !translationKey) {
    return json(400, { ok: false, error: "Missing issue." });
  }

  // The issue must exist and be published: this is what guarantees an email
  // body and page exist, so the tick never has to defer it.
  const entries: NewsletterEntry[] = [];
  for (const lang of ["zh-TW", "en"] as Lang[]) {
    for (const e of await getNewsletterEntries(lang, { includeScheduled: true })) {
      if (e.collection === collection && e.translationKey === translationKey) {
        entries.push(e);
      }
    }
  }
  if (entries.length === 0) {
    return json(404, { ok: false, error: "That issue isn't in the published content (is it merged, and not a draft?)." });
  }

  const db = getNewsletterDb();
  const existing = await getCampaignsForKey(db, collection, translationKey);

  if (body.action === "cancel") {
    const manual = existing.find(
      (c) => c.source === "manual" && (c.status === "scheduled" || c.status === "draft"),
    );
    if (!manual) {
      return json(409, {
        ok: false,
        error: "Nothing to cancel — there is no scheduled send from this page for that issue.",
      });
    }
    // The UPDATE re-checks status, so a send that started a moment ago is not stopped halfway.
    if (!(await cancelManualCampaign(db, manual.id))) {
      return json(409, { ok: false, error: "It already started sending and can't be canceled." });
    }
    return json(200, { ok: true });
  }

  if (body.action !== "schedule") {
    return json(400, { ok: false, error: "Unknown action." });
  }

  const state = schedulability(
    entries.find((e) => e.sendAt)?.sendAt?.toISOString() ?? null,
    existing,
  );
  if (!state.canSchedule) {
    return json(409, { ok: false, error: state.reason ?? "This issue can't be scheduled." });
  }

  const input = validateScheduleInput(
    { scheduledAt: body.scheduledAt, tiers: body.tiers },
    Date.now(),
  );
  if (!input.ok) return json(400, input);

  // Lining a send up before the article is live is the point of listing
  // scheduled articles, but the email can't go out before the article does.
  const publishAt = Math.min(...entries.map((e) => e.publishedAt.getTime()));
  if (Date.parse(input.scheduledAt) < publishAt) {
    return json(400, {
      ok: false,
      error: `The send time is before the article publishes (${new Date(publishAt).toISOString()}).`,
    });
  }

  const id = manualCampaignId(collection, translationKey);
  const mine = existing.find((c) => c.id === id);
  try {
    if (mine) {
      if (!(await rescheduleManualCampaign(db, id, input.scheduledAt, input.tiers))) {
        return json(409, { ok: false, error: "It already started sending and can't be changed." });
      }
    } else {
      await createManualCampaign(db, {
        collection,
        translationKey,
        scheduledAt: input.scheduledAt,
        tiers: input.tiers,
      });
    }
  } catch (err) {
    // A primary-key collision means two clicks raced; the row exists, so the
    // safe answer is to report rather than insert again.
    console.error("[admin] schedule failed", err);
    return json(409, { ok: false, error: "Could not schedule — reload and check its status." });
  }

  return json(200, { ok: true, scheduledAt: input.scheduledAt, tiers: input.tiers ?? null });
};

/** The row that best describes an issue: a live one beats a cancelled one. */
function pickCurrent(rows: Campaign[]): Campaign | null {
  if (rows.length === 0) return null;
  const rank = (c: Campaign) =>
    c.status === "sending" || c.status === "sent" ? 3
    : c.status === "scheduled" || c.status === "draft" ? 2
    : 1;
  return [...rows].sort(
    (a, b) => rank(b) - rank(a) || b.updated_at.localeCompare(a.updated_at),
  )[0];
}

/**
 * Whether this page may schedule the issue, and if not, why.
 *
 * Refuses anything the reconciler owns or that has already gone out, so the
 * two ways of scheduling can never both hold a row for one issue.
 */
function schedulability(
  frontmatterSendAt: string | null,
  rows: Campaign[],
): { canSchedule: boolean; reason: string | null } {
  if (frontmatterSendAt) {
    return {
      canSchedule: false,
      reason: "Its file has newsletterSendAt, so the build manages the send. Edit the file to change it.",
    };
  }
  if (rows.some((c) => c.status === "sending")) {
    return { canSchedule: false, reason: "It is sending right now." };
  }
  if (rows.some((c) => c.status === "sent")) {
    return { canSchedule: false, reason: "It has already been sent." };
  }
  if (rows.some((c) => c.source === "frontmatter" && (c.status === "scheduled" || c.status === "draft"))) {
    return {
      canSchedule: false,
      reason: "A build-managed send is pending for it. Remove newsletterSendAt from its file first.",
    };
  }
  return { canSchedule: true, reason: null };
}

function json(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
