import type { APIRoute, GetStaticPaths } from "astro";
import {
  getNewsletterEntries,
  type NewsletterEntry,
} from "../../../utils/newsletter";
import {
  htmlToText,
  inlineEmailStyles,
} from "../../../lib/newsletter/inline-styles";
import { ORIGIN } from "../../../lib/newsletter/strings";
import {
  PLACEHOLDERS,
  emailShell,
  escapeHtml,
} from "../../../lib/newsletter/templates";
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
 */
export const prerender = true;

export const getStaticPaths: GetStaticPaths = async () => {
  const paths: { params: { slug: string }; props: { entry: NewsletterEntry } }[] =
    [];

  for (const lang of ["zh-TW", "en"] as Lang[]) {
    for (const entry of await getNewsletterEntries(lang)) {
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

  const bodyHtml = buildBodyHtml(entry);
  const bodyText = buildBodyText(entry);

  const payload = {
    subject: entry.subject,
    html: bodyHtml,
    text: bodyText,
    // The sender HEADs this before sending, so the email never links a page
    // that the latest build has not published.
    path: entry.href,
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

/** The HTML body, with a placeholder where the per-recipient footer goes. */
function buildBodyHtml(entry: NewsletterEntry): string {
  const readOnline = `${ORIGIN}${entry.href}`;
  const label = entry.lang === "en" ? "Read online" : "在網站上閱讀";

  const header = `<p style="margin:0 0 24px;font-size:13px;color:#6b6b6b;">
<a href="${escapeHtml(readOnline)}" style="color:#6b6b6b;">${label} →</a>
</p>
<h1 style="margin:0 0 8px;font-size:24px;line-height:1.3;font-weight:700;color:#1a1a1a;">${escapeHtml(entry.title)}</h1>`;

  const tldr = entry.tldr
    ? `<p style="margin:0 0 24px;padding:12px 16px;background:#f6f6f6;border-radius:6px;font-size:15px;line-height:1.7;color:#1a1a1a;">${escapeHtml(entry.tldr)}</p>`
    : `<div style="height:16px;"></div>`;

  const content = inlineEmailStyles(entry.html);

  return emailShell({
    lang: entry.lang,
    // The inbox preview line. `description` is written as the SEO subtitle, so
    // it is already a one-line summary of the piece.
    preheader: entry.description,
    bodyHtml: `${header}${tldr}${content}`,
    footerHtml: PLACEHOLDERS.footerHtml,
  });
}

/** The text/plain alternative, likewise with a footer placeholder. */
function buildBodyText(entry: NewsletterEntry): string {
  const readOnline = `${ORIGIN}${entry.href}`;
  const label = entry.lang === "en" ? "Read online" : "在網站上閱讀";

  // Built as blocks and joined with a blank line, rather than as lines with a
  // filter: an earlier version filtered out empty strings to drop the optional
  // tldr, which also swallowed every deliberate blank line and ran the footer
  // into the body.
  const blocks: string[] = [
    `${entry.title}\n${"=".repeat(Math.min(entry.title.length * 2, 60))}`,
  ];
  if (entry.tldr) blocks.push(entry.tldr);
  blocks.push(htmlToText(entry.html));
  blocks.push(`—\n${label}: ${readOnline}`);
  blocks.push(PLACEHOLDERS.footerText);

  return blocks.join("\n\n");
}
