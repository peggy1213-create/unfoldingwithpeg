import { getCollection, type CollectionEntry } from "astro:content";
import { postSlug, type Lang, type Post } from "./i18n";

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
  /** Root-relative canonical path of the entry's own page. */
  href: string;
  /** Rendered Markdown, available at build time. */
  html: string;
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

/** Whether an entry is published: not a draft, and its date has arrived. */
function isLive(data: { draft: boolean; publishedAt: Date }): boolean {
  if (data.draft) return false;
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
): Promise<NewsletterEntry[]> {
  const posts = await getCollection(
    "posts",
    (p: Post) => isLive(p.data) && p.data.lang === lang && p.data.newsletter,
  );

  const issues = await getCollection(
    "issues",
    (i: Issue) => isLive(i.data) && i.data.lang === lang,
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
      href: postHrefFor(slug, lang),
      html: post.rendered?.html ?? "",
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
      href: issueHref(slug, lang),
      html: issue.rendered?.html ?? "",
    });
  }

  return entries.sort(
    (a, b) => b.publishedAt.getTime() - a.publishedAt.getTime(),
  );
}

/** Published entries from the `issues` collection alone, newest first. */
export async function getIssueEntries(
  lang: Lang,
): Promise<NewsletterEntry[]> {
  const all = await getNewsletterEntries(lang);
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
