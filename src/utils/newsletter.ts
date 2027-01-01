import { getCollection, type CollectionEntry } from "astro:content";
import { postSlug, type Lang, type Post } from "./i18n";
import { emailCopyKey, type EmailCopy } from "../lib/newsletter/email-copy";

export { applyEmailCopy, emailCopyKey, type EmailCopy } from "../lib/newsletter/email-copy";

/**
 * The newsletter's view over the content collections.
 *
 * An issue of the newsletter is one of two things:
 *
 *   - a blog post with `newsletter: true` — the normal case, so that writing
 *     an article and sending it are one act rather than two, and
 *   - an entry in the `issues` collection — link roundups and short notes that
 *     are written for the list and do not belong in the knowledge map.
 *
 * Both use the same `<slug>.<lang>.md` + `translationKey` convention, so this
 * module flattens them into one `NewsletterEntry` shape and everything
 * downstream (archive pages, email bodies, the sender) works on that.
 */

export type Issue = CollectionEntry<"issues">;

export interface NewsletterEntry {
  /** Which collection it came from — decides its URL and its page template. */
  collection: "posts" | "issues";
  /** Shared across the zh-TW and en versions. The campaign key. */
  translationKey: string;
  slug: string;
  lang: Lang;
  title: string;
  description: string;
  tldr?: string;
  tags: string[];
  /**
   * The post's category, which drives the email's accent colour (see
   * emailAccent() in src/lib/newsletter/brand-email.ts) so a topic reads as
   * the same colour in the inbox as on the site. Absent for `issues`, which
   * are not part of the knowledge map and take the brand accent instead.
   */
  category?: string;
  publishedAt: Date;
  updatedAt: Date;
  /** Subject line for the email; falls back to the title. */
  subject: string;
  /**
   * When this issue should be emailed, or undefined to never email it.
   *
   * Set as `newsletterSendAt` in frontmatter. The build writes every entry
   * that has one into /newsletter/email/schedule.json, which the Worker tick
   * reconciles into `campaigns` rows. Absence is the default and means the
   * entry is published to the site but never sent.
   */
  sendAt?: Date;
  /**
   * True for an issue that is emailed but never published: it has no page, no
   * archive entry, no sitemap or feed entry. Only `issues` can be email-only.
   */
  emailOnly: boolean;
  /**
   * Warm-up tiers to send to, sorted and de-duplicated, or undefined for every
   * tier. Written into `campaigns.target_tiers` by the schedule reconciler.
   */
  tiers?: number[];
  /**
   * Root-relative canonical path of the entry's own page. For an email-only
   * issue no such page exists; the value is never linked or probed.
   */
  href: string;
  /** Rendered Markdown, available at build time. */
  html: string;
  /**
   * Email-only intro (from an email copy), rendered. Set only by
   * applyEmailCopy(); the email puts it under the headline, ahead of the TL;DR
   * and the post. Pages never see it.
   */
  intro?: string;
  /**
   * Repo-relative path of the Markdown file this entry was read from, e.g.
   * `src/content/issues/newsletter-is-moving.en.md`. Used by the admin editor
   * to commit an edit back to it. Always computed here from the collection's
   * own entry id, never taken from a request.
   */
  sourcePath?: string;
}

/**
 * Paths under /newsletter/ that belong to the signup lifecycle, not to an
 * issue. An issue slug that collided with one of these would be shadowed by
 * the static route and silently unreachable, so `getNewsletterEntries` throws
 * on one rather than letting the build ship a broken archive link.
 */
export const RESERVED_NEWSLETTER_SLUGS = new Set([
  "confirm",
  "confirmed",
  "email",
  "preferences",
  "unsubscribe",
  "unsubscribed",
]);

/**
 * Whether an entry is published: not a draft, and its date has arrived.
 *
 * `includeScheduled` also admits a merged, non-draft entry whose date is still
 * ahead. Only the admin asks for that, so a newsletter can be lined up before
 * the article goes live. Everything that publishes or sends (pages, email
 * bodies, the schedule manifest) keeps the default.
 */
function isLive(
  data: { draft: boolean; publishedAt: Date },
  includeScheduled = false,
): boolean {
  if (data.draft) return false;
  if (includeScheduled) return true;
  // Matches isLive() in i18n.ts: the dev server ignores the date so a
  // scheduled issue can be previewed without editing its frontmatter, and
  // Date.now() is read per call because workerd's clock does not advance in
  // module scope.
  if (import.meta.env.DEV) return true;
  return data.publishedAt.getTime() <= Date.now();
}

function issueHref(slug: string, lang: Lang): string {
  return lang === "en" ? `/en/newsletter/${slug}/` : `/newsletter/${slug}/`;
}

function postHrefFor(slug: string, lang: Lang): string {
  return lang === "en" ? `/en/posts/${slug}/` : `/posts/${slug}/`;
}

/**
 * Every published newsletter entry in one language, newest first.
 *
 * Posts are included only when they opt in with `newsletter: true`; the
 * content schema already refuses that flag without a `translationKey`, so the
 * campaign key is guaranteed here.
 */
export async function getNewsletterEntries(
  lang: Lang,
  opts: { includeScheduled?: boolean } = {},
): Promise<NewsletterEntry[]> {
  const scheduled = opts.includeScheduled === true;
  const posts = await getCollection(
    "posts",
    (p: Post) =>
      isLive(p.data, scheduled) && p.data.lang === lang && p.data.newsletter,
  );

  const issues = await getCollection(
    "issues",
    (i: Issue) => isLive(i.data, scheduled) && i.data.lang === lang,
  );

  const entries: NewsletterEntry[] = [];

  for (const post of posts) {
    const slug = postSlug(post);
    entries.push({
      collection: "posts",
      // Guaranteed by the schema's refine() on `newsletter`.
      translationKey: post.data.translationKey!,
      slug,
      lang,
      title: post.data.title,
      description: post.data.description,
      tldr: post.data.tldr,
      tags: post.data.tags,
      category: post.data.category,
      publishedAt: post.data.publishedAt,
      updatedAt: post.data.updatedAt,
      subject: post.data.newsletterSubject ?? post.data.title,
      sendAt: post.data.newsletterSendAt,
      emailOnly: false,
      href: postHrefFor(slug, lang),
      html: post.rendered?.html ?? "",
      sourcePath: `src/content/posts/${post.id}.md`,
    });
  }

  for (const issue of issues) {
    const slug = postSlug(issue as unknown as Post);
    if (RESERVED_NEWSLETTER_SLUGS.has(slug)) {
      throw new Error(
        `Issue slug "${slug}" collides with a reserved /newsletter/ route ` +
          `(${[...RESERVED_NEWSLETTER_SLUGS].join(", ")}). Rename the file.`,
      );
    }
    entries.push({
      collection: "issues",
      translationKey: issue.data.translationKey,
      slug,
      lang,
      title: issue.data.title,
      description: issue.data.description,
      tldr: issue.data.tldr,
      tags: issue.data.tags,
      publishedAt: issue.data.publishedAt,
      updatedAt: issue.data.updatedAt,
      subject: issue.data.newsletterSubject ?? issue.data.title,
      sendAt: issue.data.newsletterSendAt,
      emailOnly: issue.data.emailOnly,
      tiers: issue.data.newsletterTiers
        ? [...new Set(issue.data.newsletterTiers)].sort((a, b) => a - b)
        : undefined,
      href: issueHref(slug, lang),
      html: issue.rendered?.html ?? "",
      sourcePath: `src/content/issues/${issue.id}.md`,
    });
  }

  return entries.sort(
    (a, b) => b.publishedAt.getTime() - a.publishedAt.getTime(),
  );
}

/**
 * Entries that have a public page: everything except email-only issues.
 *
 * The archive, the homepage entry point, the sitemap and the feeds must use
 * this, never getNewsletterEntries(): an email-only issue has no page, so
 * listing it would publish a link to a 404 (and its title) on the public site.
 */
export async function getPublicNewsletterEntries(
  lang: Lang,
): Promise<NewsletterEntry[]> {
  const all = await getNewsletterEntries(lang);
  return all.filter((e) => !e.emailOnly);
}

/** Published entries from the `issues` collection alone, newest first. */
export async function getIssueEntries(
  lang: Lang,
): Promise<NewsletterEntry[]> {
  const all = await getPublicNewsletterEntries(lang);
  return all.filter((e) => e.collection === "issues");
}

/** One entry by translation key and language, or null. */
export async function getNewsletterEntry(
  translationKey: string,
  lang: Lang,
): Promise<NewsletterEntry | null> {
  const all = await getNewsletterEntries(lang);
  return all.find((e) => e.translationKey === translationKey) ?? null;
}

/**
 * Every (translationKey, lang) pair that has a published entry.
 *
 * Used by the build-time email-body route to decide what to emit. A key with
 * only one language published appears once: the sender skips the missing side
 * rather than falling back to the other language, which is the behaviour the
 * two-independent-lists design requires.
 */
export async function getNewsletterBuildTargets(): Promise<
  { translationKey: string; lang: Lang }[]
> {
  const out: { translationKey: string; lang: Lang }[] = [];
  for (const lang of ["zh-TW", "en"] as Lang[]) {
    for (const entry of await getNewsletterEntries(lang)) {
      out.push({ translationKey: entry.translationKey, lang });
    }
  }
  return out;
}

/** One scheduled send, as the build publishes it for the Worker to act on. */
export interface ScheduledIssue {
  translationKey: string;
  collection: "posts" | "issues";
  /** ISO 8601 UTC. */
  sendAt: string;
  /** Warm-up tiers to send to. Absent means every tier. */
  tiers?: number[];
  /** Languages that actually have a published body, for the log line. */
  langs: Lang[];
}

/**
 * Every issue that frontmatter says to email, keyed on the translation pair.
 *
 * This is the whole of the scheduling input. It is emitted at build time to
 * /newsletter/email/schedule.json and reconciled into `campaigns` by the
 * Worker tick, so an article's send time lives in the same file, and the same
 * commit, as the article.
 *
 * Note what the build order gives us for free: the manifest only exists once
 * the issue's page and email body have been built, so a campaign created from
 * it can never be scheduled against an unpublished page. The race between the
 * GitHub Actions build and the Worker's cron — the thing a hand-written
 * campaign row has to be timed around — simply does not arise here.
 *
 * Throws when the two languages of one key disagree about the send time.
 * There is no sensible winner: a campaign sends the pair, so an ambiguous
 * time has to be a build error rather than a coin toss.
 */
export async function getNewsletterSchedule(): Promise<ScheduledIssue[]> {
  const byKey = new Map<
    string,
    { entry: ScheduledIssue; seen: { lang: Lang; iso: string }[] }
  >();

  for (const lang of ["zh-TW", "en"] as Lang[]) {
    for (const entry of await getNewsletterEntries(lang)) {
      if (!entry.sendAt) continue;
      const iso = entry.sendAt.toISOString();
      const id = `${entry.collection}:${entry.translationKey}`;
      const existing = byKey.get(id);

      if (!existing) {
        byKey.set(id, {
          entry: {
            translationKey: entry.translationKey,
            collection: entry.collection,
            sendAt: iso,
            ...(entry.tiers ? { tiers: entry.tiers } : {}),
            langs: [lang],
          },
          seen: [{ lang, iso }],
        });
        continue;
      }

      // The audience is as ambiguous as the time: a campaign sends the pair,
      // so the two files must name the same tiers. A mismatch would otherwise
      // quietly mean "everyone" or "a different set", and sending to the wrong
      // people cannot be undone.
      const tiersHere = (entry.tiers ?? []).join(",");
      const tiersFirst = (existing.entry.tiers ?? []).join(",");
      if (tiersHere !== tiersFirst) {
        throw new Error(
          `newsletterTiers disagrees between languages for ` +
            `${entry.collection} "${entry.translationKey}" ` +
            `(${existing.seen[0].lang}=[${tiersFirst}], ${lang}=[${tiersHere}]). ` +
            `Both files must name the same tiers, or neither.`,
        );
      }

      if (existing.entry.sendAt !== iso) {
        const where = [...existing.seen, { lang, iso }]
          .map((s) => `${s.lang}=${s.iso}`)
          .join(", ");
        throw new Error(
          `newsletterSendAt disagrees between languages for ` +
            `${entry.collection} "${entry.translationKey}" (${where}). ` +
            `A campaign sends both languages together, so the two files must ` +
            `carry the same send time.`,
        );
      }

      existing.entry.langs.push(lang);
      existing.seen.push({ lang, iso });
    }
  }

  return [...byKey.values()]
    .map((v) => v.entry)
    .sort((a, b) => a.sendAt.localeCompare(b.sendAt));
}

// ---------------------------------------------------------------------------
// Email copies
// ---------------------------------------------------------------------------

/**
 * Every email copy, keyed by {@link emailCopyKey}.
 *
 * Throws on a copy that points at nothing (a typo in `translationKey`, or the
 * wrong `source`), because the alternative is silently emailing the blog's
 * wording when the author believes the copy is in use. Checked against every
 * non-draft post and issue regardless of date, so a copy written ahead of a
 * scheduled article is fine.
 */
export async function getEmailCopies(): Promise<Map<string, EmailCopy>> {
  const copies = new Map<string, EmailCopy>();
  const rows = await getCollection("emails");
  if (rows.length === 0) return copies;

  const known = new Set<string>();
  for (const p of await getCollection("posts", (x: Post) => !x.data.draft && x.data.newsletter)) {
    if (p.data.translationKey) known.add(emailCopyKey("posts", p.data.translationKey, p.data.lang));
  }
  for (const i of await getCollection("issues", (x: Issue) => !x.data.draft)) {
    known.add(emailCopyKey("issues", i.data.translationKey, i.data.lang));
  }

  for (const row of rows) {
    const d = row.data;
    const key = emailCopyKey(d.source, d.translationKey, d.lang);
    if (!known.has(key)) {
      throw new Error(
        `Email copy "${row.id}" matches no ${d.source} entry with translationKey ` +
          `"${d.translationKey}" in ${d.lang} (drafts, and posts without ` +
          `newsletter: true, don't count). Fix the key or source, or delete the file.`,
      );
    }
    if (copies.has(key)) {
      throw new Error(`Two email copies for ${key}. Keep one.`);
    }
    copies.set(key, {
      source: d.source,
      translationKey: d.translationKey,
      lang: d.lang,
      subject: d.subject?.trim() || undefined,
      title: d.title?.trim() || undefined,
      description: d.description?.trim() || undefined,
      tldr: d.tldr?.trim() || undefined,
      html: row.body?.trim() ? (row.rendered?.html ?? undefined) : undefined,
    });
  }
  return copies;
}

