/**
 * The scheduling decision, with no I/O in it.
 *
 * `newsletterSendAt` in an issue's frontmatter is the only place a send time
 * is written. The build turns every such field into a manifest at
 * /newsletter/email/schedule.json; this module decides what that manifest
 * means for the `campaigns` table; src/lib/newsletter/tick.ts does the
 * fetching and the writing.
 *
 * Split out because this is the part where a mistake sends real email to real
 * people at the wrong time — or sends nothing when something was due — and
 * that is worth being able to test exhaustively against a plain array instead
 * of a database. Everything here is a pure function of (manifest, current
 * rows, now).
 */

/** The build-time manifest, served as a static asset by the same build. */
export const SCHEDULE_PATH = "/newsletter/email/schedule.json";

/**
 * Manifest shapes this Worker understands.
 *
 * Version 2 added `tiers`. It was bumped, not extended in place, because a
 * Worker that predates the field would read a tiered issue as "every tier" and
 * email the whole list. A Worker that does not recognise the version changes
 * nothing, which is the safe failure.
 */
export const SCHEDULE_VERSION = 2;

/**
 * How far in the past a `newsletterSendAt` may be and still send.
 *
 * A build can run late, so a send time that has already passed by the time
 * the manifest first reaches the Worker is normal and should still go out.
 * A time passed by more than this is something else — a back-dated article,
 * a typo'd year, an old file restored — and emailing the whole list because
 * of one cannot be undone. Past the grace period the entry is ignored, and
 * loudly.
 */
export const STALE_SEND_GRACE_MS = 24 * 60 * 60 * 1000;

/** One entry of the manifest. */
export interface ManifestIssue {
  translationKey: string;
  collection: "posts" | "issues";
  /** ISO 8601 UTC. */
  sendAt: string;
  /** Warm-up tiers to send to, sorted. Absent means every tier. */
  tiers?: number[];
}

/**
 * A tier list as the `campaigns.target_tiers` column stores it: sorted,
 * de-duplicated JSON, or null for "every tier".
 */
export function tiersToColumn(tiers: number[] | undefined): string | null {
  if (!tiers || tiers.length === 0) return null;
  return JSON.stringify([...new Set(tiers)].sort((a, b) => a - b));
}

/** Normalise a stored `target_tiers` value the same way, for comparison. */
function normalizeColumn(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return raw;
    return tiersToColumn(parsed.filter((n): n is number => typeof n === "number"));
  } catch {
    return raw;
  }
}

/** The subset of a campaign row the planner reasons about. */
export interface CampaignState {
  id: string;
  translation_key: string;
  collection: "posts" | "issues";
  status: "draft" | "scheduled" | "sending" | "sent" | "canceled";
  scheduled_at: string | null;
  target_tiers: string | null;
  source: "frontmatter" | "manual";
}

export type ScheduleAction =
  | {
      kind: "create";
      id: string;
      translationKey: string;
      collection: "posts" | "issues";
      scheduledAt: string;
      tiers?: number[];
    }
  | {
      kind: "move";
      id: string;
      scheduledAt: string;
      from: string | null;
      tiers?: number[];
    }
  | { kind: "cancel"; id: string };

export interface SchedulePlan {
  actions: ScheduleAction[];
  /** Human-readable reasons an entry was passed over, for the log. */
  skipped: string[];
}

/** The campaign id a frontmatter-scheduled issue gets. Deterministic. */
export function managedCampaignId(
  collection: "posts" | "issues",
  translationKey: string,
): string {
  return `fm:${collection}:${translationKey}`;
}

function keyOf(collection: string, translationKey: string): string {
  return `${collection}:${translationKey}`;
}

/**
 * Validate a fetched manifest. Returns null for anything it does not fully
 * understand, which the caller must read as "change nothing".
 *
 * Strict on purpose. The alternative to rejecting a malformed manifest is
 * acting on a half-understood one, and the actions here send email.
 */
export function parseScheduleManifest(payload: unknown): ManifestIssue[] | null {
  const body = payload as { version?: unknown; issues?: unknown } | null;
  if (!body || typeof body !== "object") return null;
  if (body.version !== SCHEDULE_VERSION) return null;
  if (!Array.isArray(body.issues)) return null;

  const issues: ManifestIssue[] = [];
  for (const raw of body.issues) {
    const i = raw as Partial<ManifestIssue>;
    if (
      typeof i?.translationKey !== "string" ||
      i.translationKey.length === 0 ||
      (i.collection !== "posts" && i.collection !== "issues") ||
      typeof i.sendAt !== "string" ||
      !Number.isFinite(Date.parse(i.sendAt))
    ) {
      // One bad entry is dropped rather than failing the whole manifest: the
      // other issues in it are still perfectly well described, and refusing
      // them all would turn a typo in one article into a missed send for
      // another.
      continue;
    }
    // A tier list that is present but unusable must drop the whole entry. The
    // tempting fallback is "no tiers", which means every tier, and that turns
    // a typo into an email to people the issue was never meant for.
    let tiers: number[] | undefined;
    if (i.tiers !== undefined) {
      if (
        !Array.isArray(i.tiers) ||
        i.tiers.length === 0 ||
        !i.tiers.every((n) => Number.isInteger(n) && n >= 1 && n <= 4)
      ) {
        continue;
      }
      tiers = [...new Set(i.tiers)].sort((a, b) => a - b);
    }
    issues.push({
      translationKey: i.translationKey,
      collection: i.collection,
      sendAt: i.sendAt,
      ...(tiers ? { tiers } : {}),
    });
  }
  return issues;
}

/**
 * Work out what to change so `campaigns` matches the published content.
 *
 * Will:
 *   - create a campaign for an issue that now carries a send time,
 *   - move one whose time changed, or revive one previously cancelled,
 *   - cancel one whose `newsletterSendAt` was removed.
 *
 * Will not, and these are the point:
 *   - touch a campaign a human wrote (`source: "manual"`). They may have
 *     picked a different time or audience deliberately, and a second row for
 *     one issue would double-send.
 *   - touch a campaign that is `sending` or `sent`. Mail already in flight
 *     cannot be rescheduled and sent mail cannot be unsent, so editing the
 *     article afterwards — fixing a typo a month later — changes nothing.
 *   - send on a time more than STALE_SEND_GRACE_MS in the past.
 *
 * `now` is passed in rather than read, so the stale-date boundary is testable.
 */
export function planScheduleReconcile(
  manifest: ManifestIssue[],
  existing: CampaignState[],
  now: number,
): SchedulePlan {
  const actions: ScheduleAction[] = [];
  const skipped: string[] = [];

  const byKey = new Map(
    existing.map((c) => [keyOf(c.collection, c.translation_key), c]),
  );
  const wanted = new Set<string>();

  for (const issue of manifest) {
    const key = keyOf(issue.collection, issue.translationKey);
    const parsed = Date.parse(issue.sendAt);
    if (!Number.isFinite(parsed)) {
      skipped.push(`${key}: unparseable sendAt "${issue.sendAt}"`);
      continue;
    }

    // Counted as wanted only once the date itself is usable, so a stale or
    // malformed entry cannot keep an otherwise-cancellable campaign alive.
    wanted.add(key);

    if (now - parsed > STALE_SEND_GRACE_MS) {
      skipped.push(
        `${key}: sendAt ${issue.sendAt} is more than 24h in the past`,
      );
      continue;
    }

    const scheduledAt = new Date(parsed).toISOString();
    const current = byKey.get(key);

    if (!current) {
      actions.push({
        kind: "create",
        id: managedCampaignId(issue.collection, issue.translationKey),
        translationKey: issue.translationKey,
        collection: issue.collection,
        scheduledAt,
        tiers: issue.tiers,
      });
      continue;
    }

    if (current.source !== "frontmatter") {
      skipped.push(`${key}: owned by manual campaign ${current.id}`);
      continue;
    }
    if (current.status === "sending" || current.status === "sent") {
      skipped.push(`${key}: already ${current.status}`);
      continue;
    }
    if (
      current.status === "scheduled" &&
      current.scheduled_at === scheduledAt &&
      normalizeColumn(current.target_tiers) === tiersToColumn(issue.tiers)
    ) {
      continue; // already right
    }

    actions.push({
      kind: "move",
      id: current.id,
      scheduledAt,
      from: current.scheduled_at,
      tiers: issue.tiers,
    });
  }

  for (const campaign of existing) {
    if (campaign.source !== "frontmatter") continue;
    if (campaign.status !== "draft" && campaign.status !== "scheduled") continue;
    if (wanted.has(keyOf(campaign.collection, campaign.translation_key))) {
      continue;
    }
    actions.push({ kind: "cancel", id: campaign.id });
  }

  return { actions, skipped };
}
