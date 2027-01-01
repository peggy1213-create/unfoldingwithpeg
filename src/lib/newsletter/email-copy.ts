import type { NewsletterEntry } from "../../utils/newsletter";
import type { Lang } from "../../utils/i18n";

/**
 * Email copies: wording that replaces a post's own in the newsletter email, and
 * only there. Pure (no content-collection access) so the admin's browser-side
 * preview applies exactly the rule the build does.
 */

/** Wording that replaces a post's own in the email, and only there. */
export interface EmailCopy {
  source: "posts" | "issues";
  translationKey: string;
  lang: Lang;
  subject?: string;
  title?: string;
  description?: string;
  tldr?: string;
  /** Rendered intro, when the copy has one. Shown above the post, never instead of it. */
  html?: string;
}

export const emailCopyKey = (
  source: "posts" | "issues",
  translationKey: string,
  lang: Lang,
) => `${source}:${translationKey}:${lang}`;

/**
 * The entry as the EMAIL should show it: its copy's wording where there is
 * one, the post's own elsewhere. Used only where an email is built or
 * previewed. Pages, the archive and feeds keep using the unmodified entry, so
 * a copy can never change what the blog shows.
 *
 * The subject follows the email headline when the copy sets one and no subject
 * of its own, since a headline rewritten for the email and a subject still
 * carrying the blog's title would disagree in the inbox.
 */
export function applyEmailCopy(
  entry: NewsletterEntry,
  copy: EmailCopy | undefined,
): NewsletterEntry {
  if (!copy) return entry;
  return {
    ...entry,
    title: copy.title ?? entry.title,
    description: copy.description ?? entry.description,
    tldr: copy.tldr ?? entry.tldr,
    subject: copy.subject ?? copy.title ?? entry.subject,
    // The copy's body is an intro ABOVE the article, set off by a rule (an <hr>,
    // which the email styles as a light grey line). It never replaces the
    // article: the email always carries the whole post.
    html: copy.html ? `${copy.html}\n<hr>\n${entry.html}` : entry.html,
  };
}
