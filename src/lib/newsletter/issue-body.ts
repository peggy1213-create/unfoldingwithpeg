import type { NewsletterEntry } from "../../utils/newsletter";
import { htmlToText, inlineEmailStyles } from "./inline-styles";
import { ORIGIN } from "./strings";
import { FONTS, LIGHT, RADIUS, SPACE, emailAccent } from "./brand-email";
import { PLACEHOLDERS, emailShell, escapeHtml } from "./templates";

/**
 * How an issue's body is built, for both the thing that sends it and the
 * thing that previews it.
 *
 * It lives here rather than in the route that generates
 * /newsletter/email/<key>.<lang>.json so that the dev preview at /dev/email/
 * renders the *same* bytes the sender will post to SES. A preview built from
 * a second copy of this logic would drift, and the first sign of the drift
 * would be a live send.
 *
 * Both functions leave a placeholder where the per-recipient footer goes; see
 * PLACEHOLDERS and personalize() in templates.ts.
 */

/** The HTML body, with a placeholder where the per-recipient footer goes. */
export function buildIssueBodyHtml(entry: NewsletterEntry): string {
  const readOnline = `${ORIGIN}${entry.href}`;
  const label = entry.lang === "en" ? "Read online" : "在網站上閱讀";
  const accent = emailAccent(entry.category);

  const dateLabel = new Intl.DateTimeFormat(
    entry.lang === "en" ? "en" : "zh-TW",
    { dateStyle: "long", timeZone: "Asia/Taipei" },
  ).format(entry.publishedAt);

  // An email-only issue has no page, so there is nothing to link to. The link
  // is left out rather than pointing at a 404.
  const readOnlineLink = entry.emailOnly
    ? ""
    : `&nbsp;·&nbsp;<a href="${escapeHtml(readOnline)}" style="color:${LIGHT.subtle};text-decoration:underline;">${label} →</a>`;

  const header =
    `<h1 class="uwp-text" style="margin:0 0 ${SPACE[3]};font-family:${FONTS.display};` +
    `font-size:28px;line-height:1.2;letter-spacing:-0.02em;font-weight:600;color:${LIGHT.text};">` +
    `${escapeHtml(entry.title)}</h1>` +
    `<p class="uwp-subtle" style="margin:0 0 ${SPACE[6]};font-size:13px;color:${LIGHT.subtle};">` +
    `${escapeHtml(dateLabel)}${readOnlineLink}` +
    `</p>`;

  // Mirrors .post__tldr on the site: a surface card with a hairline and the
  // category accent down the left edge.
  const tldr = entry.tldr
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 ${SPACE[6]};">` +
      `<tr><td class="uwp-sunken uwp-rule" style="padding:${SPACE[4]} ${SPACE[5]};background:${LIGHT.sunken};` +
      `border:1px solid ${LIGHT.borderSubtle};border-left:3px solid ${accent};border-radius:${RADIUS.md};">` +
      `<p class="uwp-text" style="margin:0;font-size:16px;line-height:1.7;color:${LIGHT.text};">${escapeHtml(entry.tldr)}</p>` +
      `</td></tr></table>`
    : "";

  const content = inlineEmailStyles(entry.html, accent);

  // An email copy's intro sits under the headline, followed by the same light
  // grey rule the article's own <hr> gets, and then the TL;DR and the post.
  const intro = entry.intro
    ? inlineEmailStyles(`${entry.intro}\n<hr>`, accent)
    : "";

  return emailShell({
    lang: entry.lang,
    // The inbox preview line. `description` is written as the SEO subtitle, so
    // it is already a one-line summary of the piece.
    preheader: entry.description,
    // The category reads as a section label above the title, as it does on the
    // site's post header.
    eyebrow: entry.category,
    accent,
    bodyHtml: `${header}${intro}${tldr}${content}`,
    footerHtml: PLACEHOLDERS.footerHtml,
  });
}

/** The text/plain alternative, likewise with a footer placeholder. */
export function buildIssueBodyText(entry: NewsletterEntry): string {
  const readOnline = `${ORIGIN}${entry.href}`;
  const label = entry.lang === "en" ? "Read online" : "在網站上閱讀";

  // Built as blocks and joined with a blank line, rather than as lines with a
  // filter: an earlier version filtered out empty strings to drop the optional
  // tldr, which also swallowed every deliberate blank line and ran the footer
  // into the body.
  const blocks: string[] = [
    `${entry.title}\n${"=".repeat(Math.min(entry.title.length * 2, 60))}`,
  ];
  if (entry.intro) blocks.push(htmlToText(entry.intro), "---");
  if (entry.tldr) blocks.push(entry.tldr);
  blocks.push(htmlToText(entry.html));
  if (!entry.emailOnly) blocks.push(`—\n${label}: ${readOnline}`);
  blocks.push(PLACEHOLDERS.footerText);

  return blocks.join("\n\n");
}
