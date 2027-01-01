import type { APIRoute, GetStaticPaths } from "astro";
import {
  applyEmailCopy,
  emailCopyKey,
  getEmailCopies,
  getNewsletterEntries,
  type NewsletterEntry,
} from "../../../utils/newsletter";
import {
  buildIssueBodyHtml,
  buildIssueBodyText,
} from "../../../lib/newsletter/issue-body";
import type { Lang } from "../../../utils/i18n";

/**
 * Build-time email bodies: /newsletter/email/<translationKey>.<lang>.json
 *
 * This route exists because of the Workers free plan's 10 ms CPU budget per
 * invocation. Rendering an issue's Markdown, inlining its styles and deriving
 * a plain-text alternative once per recipient would never fit; doing it once
 * per language at build time costs nothing at send time. The sender then
 * fetches this asset through the ASSETS binding (an internal subrequest, so it
 * does not consume the free plan's 50 external ones) and does a single string
 * replace to drop in the recipient's own unsubscribe footer.
 *
 * It is prerendered, which also means a body only exists once the issue has
 * actually been built and published — which is exactly the liveness signal the
 * sender needs. A campaign whose body 404s is deferred rather than sent.
 *
 * Not linked from anywhere and excluded from the sitemap. It is public (the
 * ASSETS binding serves it), but it contains only the issue's own published
 * text, which is on the site anyway — no subscriber data, no tokens.
 *
 * The body itself is built by src/lib/newsletter/issue-body.ts, shared with
 * the dev-only preview at /dev/email/ so the two cannot drift.
 */
export const prerender = true;

export const getStaticPaths: GetStaticPaths = async () => {
  const paths: { params: { slug: string }; props: { entry: NewsletterEntry } }[] =
    [];
  // Email copies replace the post's wording here and nowhere else.
  const copies = await getEmailCopies();

  for (const lang of ["zh-TW", "en"] as Lang[]) {
    for (const base of await getNewsletterEntries(lang)) {
      const entry = applyEmailCopy(
        base,
        copies.get(emailCopyKey(base.collection, base.translationKey, lang)),
      );
      // The filename carries both the campaign key and the language, matching
      // what the sender asks for in src/lib/newsletter/tick.ts.
      paths.push({
        params: { slug: `${entry.translationKey}.${lang}` },
        props: { entry },
      });
    }
  }

  return paths;
};

export const GET: APIRoute = async ({ props }) => {
  const entry = props.entry as NewsletterEntry;

  const payload = {
    subject: entry.subject,
    html: buildIssueBodyHtml(entry),
    text: buildIssueBodyText(entry),
    // The sender HEADs this before sending, so the email never links a page
    // that the latest build has not published.
    // Null for an email-only issue, which has no page: the sender probes this
    // path before sending and skips the probe when there is none.
    path: entry.emailOnly ? null : entry.href,
    translationKey: entry.translationKey,
    lang: entry.lang,
    publishedAt: entry.publishedAt.toISOString(),
  };

  return new Response(JSON.stringify(payload), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      // Immutable per build: the filename is keyed on content identity, and a
      // new build replaces the asset.
      "Cache-Control": "public, max-age=300",
    },
  });
};
